// Starts every fixture at once: npm run fixtures
import { spawn } from 'node:child_process';

const names = [
  'fixture:html',
  'fixture:hostile',
  'fixture:vite',
  'fixture:next',
  'fixture:react18',
];
const children = names.map((name) =>
  spawn('npm', ['run', name], { stdio: 'inherit', shell: process.platform === 'win32' }),
);
const stop = () => {
  for (const child of children) child.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
