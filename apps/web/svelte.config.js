export default {
  compilerOptions: {
    warningFilter: (warning) =>
      warning.code !== 'const_tag_deprecated' && warning.code !== 'class_directive_deprecated',
  },
};
