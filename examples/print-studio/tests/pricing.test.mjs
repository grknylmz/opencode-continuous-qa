import test from 'node:test'
import assert from 'node:assert/strict'
import {priceForOrder, priceForPreview} from '../pricing.mjs'
for(const fn of [priceForOrder,priceForPreview]){
  test(fn.name,()=>{for(const n of [-1,0,1,2.4,3,200])assert.equal(fn(n),12*Math.floor(Math.max(0,n)))})
}
