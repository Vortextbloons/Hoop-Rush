#!/usr/bin/env python3
"""One-shot script: remove every code comment from tracked files in this repo.

Run:  python remove-comments.py [--dry-run] [path-substring ...]
  - With no paths, processes every tracked file (git ls-files).
  - With path substrings, only files whose repo-relative path contains one.
  - --dry-run reports what would change without writing.

JS/TS (and <script> blocks in .svelte/.html) are located with the real
@typescript-eslint parser via a temporary Bun helper, so regex literals,
template literals and strings are never mistaken for comments. Stripped
JS/TS is AST-compared against the original; a mismatch aborts that file.
Python uses tokenize. Other languages use small dedicated lexers below.
This file deletes itself from disk indirectly: it removes its helper in
`finally`, and the caller deletes this script after a successful run.
"""

import argparse
import hashlib
import io
import json
import re
import subprocess
import sys
import tempfile
import tokenize
from bisect import bisect_right
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HELPER_NAME = ".remove-comments-helper.mjs"


# --------------------------------------------------------------------------
# Locating the JS parser / Svelte compiler inside Bun's isolated store
# --------------------------------------------------------------------------

def _version_key(p: Path):
    m = re.search(r"@(\d+)\.(\d+)\.(\d+)", p.as_posix())
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0)


def find_parser_entry(root: Path) -> Path:
    candidates = []
    store = root / "node_modules" / ".bun"
    if store.is_dir():
        candidates += list(store.glob(
            "@typescript-eslint+parser@*/node_modules/@typescript-eslint/parser/dist/index.js"))
    for base in (root / "node_modules", root / "apps/web/node_modules",
                 root / "packages/engine/node_modules"):
        p = base / "@typescript-eslint" / "parser" / "dist" / "index.js"
        if p.exists():
            candidates.append(p)
    if not candidates:
        raise FileNotFoundError("could not locate @typescript-eslint/parser dist/index.js")
    return max(candidates, key=_version_key)


def find_svelte_entry(root: Path):
    direct = root / "apps/web/node_modules/svelte/src/compiler/index.js"
    if direct.exists():
        return direct
    store = root / "node_modules" / ".bun"
    if store.is_dir():
        cands = sorted(store.glob("svelte@*/node_modules/svelte/src/compiler/index.js"),
                       key=_version_key)
        if cands:
            return cands[-1]
    return None


HELPER_SRC = r"""
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';

const parser = await import('__PARSER_URL__');
let svelteParse = null;
try {
  const mod = await import('__SVELTE_URL__');
  svelteParse = mod.parse;
} catch {
  svelteParse = null;
}

const DROP = Symbol('drop');

function stripAst(value) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      const stripped = stripAst(item);
      if (stripped !== DROP) out.push(stripped);
    }
    return out;
  }
  if (value && typeof value === 'object') {
    if (value.type === 'Comment' || value.type === 'CSSComment') return DROP;
    if (value.type === 'Text' && typeof value.data === 'string') {
      const data = value.data.replace(/\s+/g, ' ').trim();
      return data === '' ? DROP : { type: 'Text', data };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'range' || k === 'loc' || k === 'start' || k === 'end' ||
          k === 'comments' || k === 'parent' || k === 'tokens' || k === 'data') continue;
      if (k === 'styles' && typeof v === 'string') {
        out[k] = v.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');
        continue;
      }
      const stripped = stripAst(v);
      if (stripped !== DROP) out[k] = stripped;
    }
    return out;
  }
  return value;
}

function hashOf(ast) {
  return createHash('sha256').update(JSON.stringify(stripAst(ast))).digest('hex');
}

const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  if (!line.trim()) continue;
  const req = JSON.parse(line);
  try {
    if (req.mode === 'svelte') {
      if (!svelteParse) {
        process.stdout.write(JSON.stringify({ id: req.id, unavailable: true }) + '\n');
        continue;
      }
      const ast = svelteParse(req.text, { modernAst: true });
      process.stdout.write(JSON.stringify({ id: req.id, hash: hashOf(ast) }) + '\n');
      continue;
    }
    const result = parser.parseForESLint(req.text, {
      loc: true,
      range: true,
      comment: true,
      jsx: false,
      filePath: req.filePath,
    });
    const comments = (result.ast.comments ?? []).map((c) => [c.range[0], c.range[1], c.type]);
    process.stdout.write(JSON.stringify({ id: req.id, comments, hash: hashOf(result.ast) }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ id: req.id, error: String((e && e.message) || e) }) + '\n');
  }
}
"""


class JsClient:
    def __init__(self, root: Path):
        self.helper_path = root / HELPER_NAME
        src = HELPER_SRC.replace("__PARSER_URL__", find_parser_entry(root).as_uri())
        svelte = find_svelte_entry(root)
        src = src.replace("__SVELTE_URL__",
                          svelte.as_uri() if svelte else "svelte:unavailable")
        self.helper_path.write_text(src, encoding="utf-8")
        self._stderr = tempfile.TemporaryFile(mode="w+b")
        self.proc = subprocess.Popen(
            ["bun", str(self.helper_path)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self._stderr,
            cwd=str(root), text=True, encoding="utf-8", bufsize=1,
        )
        self._id = 0

    def call(self, req):
        self._id += 1
        req = {**req, "id": self._id}
        self.proc.stdin.write(json.dumps(req, ensure_ascii=True) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            self._stderr.seek(0)
            tail = self._stderr.read().decode("utf-8", "replace")[-3000:]
            raise RuntimeError(f"JS helper died. stderr tail:\n{tail}")
        resp = json.loads(line)
        if resp.get("error"):
            raise ValueError(resp["error"].split("\n")[0][:300])
        return resp

    def js_comments(self, text, file_path):
        """Return (spans, ast_hash). Spans are (start, end, kind) in Python
        string offsets of `text`."""
        resp = self.call({"mode": "js", "text": text, "filePath": file_path})
        mapping = _utf16_mapping(text)
        spans = []
        for s, e, typ in resp["comments"]:
            kind = "line" if typ == "Line" else "block"
            spans.append((mapping[s], mapping[e], kind))
        return spans, resp["hash"]

    def js_hash(self, text, file_path):
        return self.call({"mode": "js", "text": text, "filePath": file_path})["hash"]

    def svelte_hash(self, text):
        resp = self.call({"mode": "svelte", "text": text})
        return resp.get("hash")  # None when the compiler is unavailable

    def close(self):
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()
        try:
            self.helper_path.unlink()
        except FileNotFoundError:
            pass
        self._stderr.close()


def _utf16_mapping(text: str):
    """mapping[u16_unit_index] = python_char_index, plus end sentinel."""
    units = len(text.encode("utf-16-le")) // 2
    mapping = [0] * (units + 1)
    u = 0
    for idx, ch in enumerate(text):
        mapping[u] = idx
        u += 2 if ord(ch) > 0xFFFF else 1
    mapping[units] = len(text)
    return mapping


# --------------------------------------------------------------------------
# Generic span application.
# Invariant: replacements preserve the number of '\n' characters, so line
# indices in the rebuilt text match the original. Lines touched by a span
# that become whitespace-only are dropped; other touched lines are
# right-trimmed. Untouched lines (including pre-existing blank lines and
# anything inside string literals) are never modified.
# --------------------------------------------------------------------------

def apply_spans(text, spans):
    if not spans:
        return text
    spans = sorted(spans)
    for (s1, e1, _), (s2, _, _) in zip(spans, spans[1:]):
        assert e1 <= s2, f"overlapping spans {(s1, e1)} {(s2, spans)}"
    line_starts = [0] + [m.end() for m in re.finditer("\n", text)]
    touched = set()
    for s, e, _ in spans:
        first = bisect_right(line_starts, s) - 1
        last = bisect_right(line_starts, max(s, e - 1)) - 1 if e > s else first
        touched.update(range(first, last + 1))
    out = []
    last = 0
    for s, e, kind in spans:
        out.append(text[last:s])
        seg = text[s:e]
        nl = seg.count("\n")
        if nl:
            out.append("\n" * nl)
        elif kind == "block":
            out.append(" ")
        last = e
    out.append(text[last:])
    lines = "".join(out).split("\n")
    kept = []
    for i, line in enumerate(lines):
        if i in touched:
            if line.strip() == "":
                continue
            line = line.rstrip(" \t")
        kept.append(line)
    return "\n".join(kept)


# --------------------------------------------------------------------------
# CSS: /* */ only; strings and unquoted url(...) are opaque.
# --------------------------------------------------------------------------

def scan_css(text):
    spans = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c in "\"'":
            quote = c
            i += 1
            while i < n:
                if text[i] == "\\":
                    i += 2
                    continue
                if text[i] == quote:
                    i += 1
                    break
                i += 1
            continue
        if text.startswith("/*", i):
            e = text.find("*/", i + 2)
            e = n if e == -1 else e + 2
            spans.append((i, e, "block"))
            i = e
            continue
        if (c in "uU" and text[i:i + 3].lower() == "url" and i + 3 < n
                and text[i + 3] == "("
                and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] in "-_"))):
            j = i + 4
            while j < n and text[j] in " \t":
                j += 1
            if j < n and text[j] in "\"'":
                i = j  # let the string branch consume it
                continue
            while j < n and text[j] != ")":
                j += 2 if text[j] == "\\" else 1
            i = j
            continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# Python: stdlib tokenize (docstrings are STRING tokens and stay).
# --------------------------------------------------------------------------

def _line_offsets(text):
    starts = [0]
    for m in re.finditer("\n", text):
        starts.append(m.end())
    return starts


def scan_python(text):
    spans = []
    starts = _line_offsets(text)
    toks = list(tokenize.generate_tokens(io.StringIO(text).readline))
    for tok in toks:
        if tok.type == tokenize.COMMENT:
            (sr, sc), (er, ec) = tok.start, tok.end
            if sr == 1 and sc == 0 and tok.string.startswith("#!"):
                continue  # shebang is an interpreter directive, not a comment
            spans.append((starts[sr - 1] + sc, starts[er - 1] + ec, "line"))
    return spans


def python_tokens_equivalent(before, after):
    def sig(t):
        try:
            toks = list(tokenize.generate_tokens(io.StringIO(t).readline))
        except Exception:
            return None
        return [(x.type, x.string) for x in toks
                if x.type not in (tokenize.COMMENT, tokenize.NL)]
    a, b = sig(before), sig(after)
    return a is not None and a == b


# --------------------------------------------------------------------------
# SQL (PostgreSQL): -- line comments, /* */ nested block comments, '...'
# strings (with '' and E'...' escapes), "..." identifiers, and $tag$
# dollar-quoted bodies. Bodies introduced by AS / DO are code and are
# scanned recursively; other dollar-quoted values are opaque data.
# --------------------------------------------------------------------------

_DOLLAR_RE = re.compile(r"\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$")


def _prev_word(text, i):
    j = i - 1
    while j >= 0 and text[j] in " \t\r\n":
        j -= 1
    end = j + 1
    while j >= 0 and (text[j].isalnum() or text[j] == "_"):
        j -= 1
    return text[j + 1:end].lower()


def scan_sql(text):
    spans = []
    stack = []  # dollar delimiters of code bodies we are inside
    i, n = 0, len(text)
    while i < n:
        if stack and text.startswith(stack[-1], i):
            i += len(stack.pop())
            continue
        c = text[i]
        if c == "-" and text.startswith("--", i):
            e = text.find("\n", i)
            e = n if e == -1 else e
            spans.append((i, e, "line"))
            i = e
            continue
        if text.startswith("/*", i):
            depth, j = 1, i + 2
            while j < n and depth:
                if text.startswith("/*", j):
                    depth += 1
                    j += 2
                elif text.startswith("*/", j):
                    depth -= 1
                    j += 2
                else:
                    j += 1
            spans.append((i, j, "block"))
            i = j
            continue
        if c == "'":
            e_str = (i > 0 and text[i - 1] in "eE"
                     and (i < 2 or not (text[i - 2].isalnum() or text[i - 2] in "_$")))
            j = i + 1
            while j < n:
                if text[j] == "\\" and e_str:
                    j += 2
                    continue
                if text[j] == "'":
                    if j + 1 < n and text[j + 1] == "'":
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == '"':
            j = i + 1
            while j < n:
                if text[j] == '"':
                    if j + 1 < n and text[j + 1] == '"':
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == "$" and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] in "_$")):
            m = _DOLLAR_RE.match(text, i)
            if m:
                delim = m.group(0)
                if _prev_word(text, i) in ("as", "do"):
                    stack.append(delim)
                    i = m.end()
                else:
                    e = text.find(delim, m.end())
                    i = n if e == -1 else e + len(delim)
                continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# Rust: // line, /* */ nested block, "..." strings, raw strings
# (r".." r#".."# br#".."# ...), char literals vs lifetimes.
# --------------------------------------------------------------------------

_RUST_RAW_RE = re.compile(r'(?:b|c|br|cr)?r(#*)"')


def scan_rust(text):
    spans = []
    i, n = 0, len(text)
    while i < n:
        if text.startswith("//", i):
            e = text.find("\n", i)
            e = n if e == -1 else e
            spans.append((i, e, "line"))
            i = e
            continue
        if text.startswith("/*", i):
            depth, j = 1, i + 2
            while j < n and depth:
                if text.startswith("/*", j):
                    depth += 1
                    j += 2
                elif text.startswith("*/", j):
                    depth -= 1
                    j += 2
                else:
                    j += 1
            spans.append((i, j, "block"))
            i = j
            continue
        c = text[i]
        prev_ident = i > 0 and (text[i - 1].isalnum() or text[i - 1] == "_")
        if c in "rbc" and not prev_ident:
            m = _RUST_RAW_RE.match(text, i)
            if m:
                closing = '"' + "#" * len(m.group(1))
                e = text.find(closing, m.end())
                i = n if e == -1 else e + len(closing)
                continue
        if c == '"':
            j = i + 1
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == '"':
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == "'":
            j = None
            if i + 1 < n and text[i + 1] == "\\":
                k = i + 2
                while k < n and text[k] not in "'\n":
                    k += 1
                if k < n and text[k] == "'":
                    j = k + 1
            elif (i + 2 < n and text[i + 2] == "'" and text[i + 1] != "\n"):
                j = i + 3
            i = j if j is not None else i + 1
            continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# YAML: # comments outside quoted scalars and block scalars. A '#' only
# starts a comment at value position (start of line or after whitespace).
# --------------------------------------------------------------------------

_YAML_BLOCK_RE = re.compile(r"(?:^|:\s+|-\s+)[|>](?:[+-]?\d*|\d*[+-]?)\s*$")


def scan_yaml(text):
    spans = []
    starts = _line_offsets(text)
    lines = text.split("\n")
    in_single = in_double = False
    block_indent = None
    for li, line in enumerate(lines):
        stripped = line.lstrip(" ")
        indent = len(line) - len(stripped)
        if block_indent is not None and not in_single and not in_double:
            if stripped == "" or indent > block_indent:
                continue
            block_indent = None
        comment_at = None
        j = 0
        code_end = len(line)
        while j < len(line):
            c = line[j]
            if in_single:
                if c == "'":
                    if j + 1 < len(line) and line[j + 1] == "'":
                        j += 2
                        continue
                    in_single = False
                j += 1
                continue
            if in_double:
                if c == "\\":
                    j += 2
                    continue
                if c == '"':
                    in_double = False
                j += 1
                continue
            if c == "#" and (j == 0 or line[j - 1] in " \t"):
                comment_at = j
                code_end = j
                break
            if c in "\"'" and (j == 0 or line[j - 1] in " \t:[{,-"):
                if c == "'":
                    in_single = True
                else:
                    in_double = True
            j += 1
        if comment_at is not None:
            spans.append((starts[li] + comment_at, starts[li] + len(line), "line"))
        if block_indent is None and not in_single and not in_double:
            if _YAML_BLOCK_RE.search(line[:code_end]):
                block_indent = indent
    return spans


# --------------------------------------------------------------------------
# TOML: # comments outside basic/literal and multiline strings.
# --------------------------------------------------------------------------

def scan_toml(text):
    spans = []
    i, n = 0, len(text)
    while i < n:
        if text.startswith('"""', i) or text.startswith("'''", i):
            delim = text[i:i + 3]
            j = i + 3
            while j < n and not text.startswith(delim, j):
                j += 2 if (delim.startswith('"') and text[j] == "\\") else 1
            i = min(n, j + 3)
            continue
        c = text[i]
        if c in "\"'":
            quote = c
            j = i + 1
            while j < n and text[j] != "\n":
                if quote == '"' and text[j] == "\\":
                    j += 2
                    continue
                if text[j] == quote:
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == "#":
            e = text.find("\n", i)
            e = n if e == -1 else e
            spans.append((i, e, "line"))
            i = e
            continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# Shell (.sh / husky hook): # comments outside quotes; shebang preserved.
# --------------------------------------------------------------------------

def scan_shell(text):
    spans = []
    i, n = 0, len(text)
    if text.startswith("#!"):
        e = text.find("\n")
        i = n if e == -1 else e
    while i < n:
        c = text[i]
        if c == "'":
            e = text.find("'", i + 1)
            i = n if e == -1 else e + 1
            continue
        if c == '"':
            j = i + 1
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == '"':
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == "\\":
            i += 2
            continue
        if c == "#" and (i == 0 or text[i - 1] in " \t\r\n;|&()"):
            e = text.find("\n", i)
            e = n if e == -1 else e
            spans.append((i, e, "line"))
            i = e
            continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# PowerShell: # line comments, <# #> block comments, '...' / "..." strings.
# --------------------------------------------------------------------------

def scan_ps1(text):
    spans = []
    i, n = 0, len(text)
    while i < n:
        if text.startswith("<#", i):
            e = text.find("#>", i + 2)
            e = n if e == -1 else e + 2
            spans.append((i, e, "block"))
            i = e
            continue
        c = text[i]
        if c == "'":
            j = i + 1
            while j < n:
                if text[j] == "'":
                    if j + 1 < n and text[j + 1] == "'":
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == '"':
            j = i + 1
            while j < n:
                if text[j] == "`":
                    j += 2
                    continue
                if text[j] == '"':
                    j += 1
                    break
                j += 1
            i = j
            continue
        if c == "`":
            i += 2
            continue
        if c == "#" and (i == 0 or text[i - 1] in " \t\r\n;("):
            e = text.find("\n", i)
            e = n if e == -1 else e
            spans.append((i, e, "line"))
            i = e
            continue
        i += 1
    return spans


# --------------------------------------------------------------------------
# Whole-line comment files (.gitignore, Dockerfile, .editorconfig, ...):
# only lines whose first non-whitespace character starts a comment.
# --------------------------------------------------------------------------

def scan_hashline(text, markers=("#",)):
    spans = []
    starts = _line_offsets(text)
    for li, line in enumerate(text.split("\n")):
        stripped = line.lstrip(" \t")
        if stripped and stripped[0] in markers:
            s = starts[li] + (len(line) - len(stripped))
            spans.append((s, starts[li] + len(line), "line"))
    return spans


# --------------------------------------------------------------------------
# Svelte / HTML markup: <!-- --> outside <script>/<style>; segments are
# scanned as JS (real parser) or CSS. Returns (spans, segments) where
# segments = [(start, end, kind)] with kind "script" | "style".
# --------------------------------------------------------------------------

_SEG_OPEN_RE = re.compile(r"<(script|style)(?=[\s>/])", re.IGNORECASE)


def _find_tag_end(text, i):
    """Index of the '>' closing the tag starting scan at i (after '<name'),
    respecting quoted attribute values and {...} expressions."""
    quote = None
    brace = 0
    n = len(text)
    j = i
    while j < n:
        c = text[j]
        if quote:
            if c == quote:
                quote = None
        elif c in "\"'":
            quote = c
        elif c == "{":
            brace += 1
        elif c == "}" and brace:
            brace -= 1
        elif c == ">" and brace == 0:
            return j
        j += 1
    return -1


def scan_markup(text):
    spans = []
    segments = []
    i, n = 0, len(text)
    while i < n:
        if text.startswith("<!--", i):
            e = text.find("-->", i + 4)
            if e == -1:
                spans.append((i, n, "html"))
                break
            spans.append((i, e + 3, "html"))
            i = e + 3
            continue
        if text[i] == "<":
            m = _SEG_OPEN_RE.match(text, i)
            if m:
                kind = m.group(1).lower()
                gt = _find_tag_end(text, m.end())
                if gt == -1:
                    break
                content_start = gt + 1
                close_re = re.compile(r"</" + kind + r"(?=[\s>/])", re.IGNORECASE)
                cm = close_re.search(text, content_start)
                content_end = cm.start() if cm else n
                segments.append((content_start, content_end, kind))
                if not cm:
                    break
                gt2 = text.find(">", cm.end())
                i = n if gt2 == -1 else gt2 + 1
                continue
            if i + 1 < n and (text[i + 1].isalpha() or text[i + 1] in "/!?"):
                gt = _find_tag_end(text, i + 1)
                i = n if gt == -1 else gt + 1
                continue
        i += 1
    return spans, segments


# --------------------------------------------------------------------------
# Per-file processing
# --------------------------------------------------------------------------

class SkipFile(Exception):
    pass


def classify(rel):
    name = rel.rsplit("/", 1)[-1]
    if name == "Dockerfile" or name.startswith("Dockerfile."):
        return "hashline"
    if name in (".gitignore", ".prettierignore", ".gitattributes", ".env.example"):
        return "hashline"
    if name == ".editorconfig":
        return "inilike"
    if rel == ".husky/pre-commit":
        return "shell"
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name[1:] else ""
    return {
        ".ts": "js", ".mts": "js", ".cts": "js",
        ".js": "js", ".mjs": "js", ".cjs": "js",
        ".svelte": "svelte", ".html": "html",
        ".css": "css", ".py": "python", ".sql": "sql", ".rs": "rust",
        ".yml": "yaml", ".yaml": "yaml", ".toml": "toml",
        ".sh": "shell", ".ps1": "ps1",
    }.get(ext)


def process_text(rel, kind, text, client):
    """Return (new_text, comment_count). Raises SkipFile to abort the file."""
    if kind == "js":
        spans, before_hash = client.js_comments(text, rel)
        if not spans:
            return text, 0
        new_text = apply_spans(text, spans)
        after_hash = client.js_hash(new_text, rel)
        if after_hash != before_hash:
            raise SkipFile("AST changed after stripping JS comments")
        return new_text, len(spans)

    if kind in ("svelte", "html"):
        spans, segments = scan_markup(text)
        seg_checks = []
        for (s, e, skind) in segments:
            seg_text = text[s:e]
            if skind == "script":
                hint = "segment.ts" if kind == "svelte" else "segment.js"
                sspans, before_hash = client.js_comments(seg_text, hint)
                seg_checks.append((s, e, sspans, seg_text, hint, before_hash))
                spans += [(s + a, s + b, k) for a, b, k in sspans]
            else:
                sspans = scan_css(seg_text)
                spans += [(s + a, s + b, k) for a, b, k in sspans]
        if not spans:
            return text, 0
        for (s, e, sspans, seg_text, hint, before_hash) in seg_checks:
            if not sspans:
                continue
            stripped_seg = apply_spans(seg_text, sspans)
            if client.js_hash(stripped_seg, hint) != before_hash:
                raise SkipFile("AST changed after stripping script-segment comments")
        new_text = apply_spans(text, spans)
        if kind == "svelte":
            before = client.svelte_hash(text)
            after = client.svelte_hash(new_text)
            if before is not None and after is not None and before != after:
                raise SkipFile("Svelte AST changed after stripping comments")
        return new_text, len(spans)

    scanners = {
        "css": scan_css,
        "python": scan_python,
        "sql": scan_sql,
        "rust": scan_rust,
        "yaml": scan_yaml,
        "toml": scan_toml,
        "shell": scan_shell,
        "ps1": scan_ps1,
        "hashline": lambda t: scan_hashline(t, ("#",)),
        "inilike": lambda t: scan_hashline(t, ("#", ";")),
    }
    spans = scanners[kind](text)
    if not spans:
        return text, 0
    new_text = apply_spans(text, spans)
    if kind == "python" and not python_tokens_equivalent(text, new_text):
        raise SkipFile("Python token stream changed after stripping comments")
    return new_text, len(spans)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("path_substrings", nargs="*")
    args = ap.parse_args()

    files = subprocess.run(
        ["git", "ls-files", "-z"], cwd=str(ROOT), check=True,
        stdout=subprocess.PIPE).stdout.decode("utf-8").split("\0")
    files = [f for f in files if f]
    if args.path_substrings:
        files = [f for f in files
                 if any(s in f for s in args.path_substrings)]

    client = None
    changed, comments_removed = [], 0
    skipped = []
    try:
        client = JsClient(ROOT)
        for idx, rel in enumerate(files, 1):
            kind = classify(rel)
            if kind is None:
                continue
            path = ROOT.joinpath(*rel.split("/"))
            try:
                raw = path.read_bytes()
            except FileNotFoundError:
                skipped.append((rel, "missing on disk"))
                continue
            bom = raw.startswith(b"\xef\xbb\xbf")
            try:
                text = raw.decode("utf-8-sig" if bom else "utf-8")
            except UnicodeDecodeError:
                skipped.append((rel, "not valid UTF-8"))
                continue
            crlf = "\r\n" in text
            norm = text.replace("\r\n", "\n")
            try:
                new_norm, count = process_text(rel, kind, norm, client)
            except SkipFile as e:
                skipped.append((rel, str(e)))
                continue
            except Exception as e:  # parser errors etc: leave file untouched
                skipped.append((rel, f"{type(e).__name__}: {e}"))
                continue
            if count == 0 or new_norm == norm:
                continue
            digest = hashlib.sha256(new_norm.encode("utf-8")).hexdigest()[:8]
            print(f"{rel}: {count} comments (sha {digest})", flush=True)
            changed.append(rel)
            comments_removed += count
            if not args.dry_run:
                out = new_norm.replace("\n", "\r\n") if crlf else new_norm
                data = out.encode("utf-8")
                if bom:
                    data = b"\xef\xbb\xbf" + data
                path.write_bytes(data)
            if idx % 200 == 0:
                print(f"...{idx}/{len(files)} files scanned", flush=True)
    finally:
        if client is not None:
            client.close()

    mode = "DRY RUN - would change" if args.dry_run else "Changed"
    print(f"\n{mode} {len(changed)} files, removed {comments_removed} comments")
    if skipped:
        print(f"Skipped {len(skipped)} files:")
        for rel, why in skipped:
            print(f"  SKIP {rel}: {why}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
