import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const python = fileURLToPath(new URL('.venv/bin/python', root));
const capture = new URL('evaluation-results/lab/capture.json', root);
const reuse = !process.argv.includes('--fresh') && existsSync(capture);
execFileSync(
  existsSync(python) ? python : 'python',
  ['-I', '-m', 'ai_operations_agent.evaluation_lab', ...(reuse ? ['--from-capture'] : [])],
  { stdio: 'inherit' },
);
