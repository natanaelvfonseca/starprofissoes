import test from "node:test";
import assert from "node:assert/strict";
import {sdrCapacity,sdrRetryDelay} from "../src/lib/sdr-capacity.ts";
test("capacity defaults bounded per unit",()=>{
 assert.deepEqual(sdrCapacity({}),{perUnitCycle:2,unitWorkers:2,hourlyAttempts:30});
 assert.deepEqual(sdrCapacity({STAR_SDR_TASKS_PER_UNIT:"1000",STAR_SDR_UNIT_WORKERS:"0",STAR_SDR_HOURLY_ATTEMPTS:"NaN"}),sdrCapacity({}));
 assert.deepEqual(sdrCapacity({STAR_SDR_TASKS_PER_UNIT:"1",STAR_SDR_UNIT_WORKERS:"1",STAR_SDR_HOURLY_ATTEMPTS:"10"}),{perUnitCycle:1,unitWorkers:1,hourlyAttempts:10});
 assert.deepEqual([1,2,3].map(sdrRetryDelay),[2,4,8]);
});
