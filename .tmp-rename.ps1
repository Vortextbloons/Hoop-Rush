$root = 'apps/web/src'
$skip = @(
  'lib\features\portrait-creator\',
  'lib\components\basketball\DeckPortrait.svelte',
  'lib\components\basketball\PlayerPortrait.svelte',
  'lib\ui\player-view.ts',
  'lib\features\franchise-universe\universe-presentation-portrait.test.ts'
)
$files = Get-ChildItem $root -Recurse -Include *.ts,*.svelte | Where-Object {
  $p = $_.FullName
  -not ($skip | Where-Object { $p -like "*$_*" })
}
foreach ($f in $files) {
  $text = [IO.File]::ReadAllText($f.FullName)
  $orig = $text
  $text = $text -replace 'portraitDescriptorForPick', 'appearanceForPick'
  $text = $text -replace 'portraitByPlayerIdOf', 'appearanceByPlayerIdOf'
  $text = $text -replace 'PortraitByPlayerId', 'AppearanceByPlayerId'
  $text = $text -replace 'portraitByPlayerId', 'appearanceByPlayerId'
  $text = $text -replace 'portraitByProspectId', 'appearanceByProspectId'
  $text = $text -replace '\.portrait\b', '.appearance'
  $text = $text -replace 'portrait: player\.appearance', 'appearance: player.appearance'
  $text = $text -replace 'descriptor=\{', 'appearance={'
  if ($text -ne $orig) {
    [IO.File]::WriteAllText($f.FullName, $text)
    Write-Host "updated $($f.FullName.Substring($root.Length))"
  }
}
Write-Host 'done'
