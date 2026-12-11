/** Algo Lab iteration 29: a progress line on its card (the jobs have no other way to say where they are). Env: RUN_ID, AWS_* */
import { getChunk, putChunk } from '../lib/book/s3';
import { getJson, putJson, type RunStatus } from '../lib/setups/store';
import { I29_STATUS_KEY } from '../lib/ml/iter29Meta';

const store = { get: getChunk, put: putChunk };
async function main() {
  const runId = process.env.RUN_ID ?? '', phase = process.argv[2] ?? '';
  const prev = await getJson<RunStatus>(store, I29_STATUS_KEY);
  if (prev?.runId !== runId) return;
  await putJson(store, I29_STATUS_KEY, { ...prev, state: 'running', phase, updatedAt: Date.now() } satisfies RunStatus);
}
main().catch((e) => { console.error(e); });
