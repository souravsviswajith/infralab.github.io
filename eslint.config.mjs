import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      '.gmp_cache/**/*',
      'src/**/*',
      'packages/**/*',
      'runtime/**/*',
      'tests/**/*',
      'server.ts',
      'vite.config.ts',
      'eslint.config.mjs',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
