import { parentPort, workerData } from 'node:worker_threads';
import jpeg from 'jpeg-js';

try {
  const image=jpeg.decode(workerData,{useTArray:true,formatAsRGBA:false,tolerantDecoding:false,maxResolutionInMP:25,maxMemoryUsageInMB:128});
  parentPort.postMessage(image.width>0&&image.height>0&&image.width*image.height<=25000000&&image.data.length===image.width*image.height*3);
} catch { parentPort.postMessage(false); }
