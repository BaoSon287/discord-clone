import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {join} from "node:path";

export function selectBatch(list, cursor, size) {
  const limit=Number(size);
  assert.ok(Number.isSafeInteger(cursor) && cursor>=0, "cursor");
  assert.ok(Number.isSafeInteger(limit) && limit>=1 && limit<=3, "batch size");
  const batch=list.slice(cursor,cursor+limit);
  assert.equal(batch.length,limit,"schedule exhausted");
  const {blockId}=batch[0];
  assert.ok(blockId && batch.every(p=>p.blockId===blockId),"do not cross a block");
  return batch;
}

// Never search for a replacement if a selected slot has already been claimed.
export async function executeBatch({list,firstSlot,out,limit,stop,execute}) {
  let cursor=firstSlot-1;
  const opened=p=>existsSync(join(out,p.runId));
  while(cursor<list.length && opened(list[cursor]))cursor++;
  assert.ok(list.slice(cursor).every(p=>!opened(p)),"gap");
  const batch=selectBatch(list,cursor,limit);
  for(const p of batch){
    if(existsSync(stop))return "paused";
    assert.ok(!opened(p),"slot already claimed");
    const meta=await execute(p);
    assert.ok(meta,"slot already claimed");
    if(meta.status!=="recorded" || meta.review)return "review";
  }
  return "complete";
}
