import { parentPort, workerData } from 'node:worker_threads';
import { PDFDocument, PDFDict, PDFArray, PDFName, PDFRawStream } from 'pdf-lib';

const blocked=new Set(['JavaScript','JS','Launch','OpenAction','AA','EmbeddedFiles','EmbeddedFile','FileAttachment','EF','Filespec','RichMedia','XFA','GoToR','GoToE','SubmitForm','ImportData']);
try{
  const document=await PDFDocument.load(workerData,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
  if(document.getPageCount()<1||document.getPageCount()>500)throw new Error();
  const objects=document.context.enumerateIndirectObjects();
  if(objects.length>50000)throw new Error();
  const seen=new Set();let examined=0;
  function inspect(value,depth=0){
    if(depth>64||++examined>200000)throw new Error();
    if(value instanceof PDFName&&blocked.has(value.decodeText()))throw new Error();
    if(!value||seen.has(value))return;
    seen.add(value);
    if(value instanceof PDFRawStream)inspect(value.dict,depth+1);
    else if(value instanceof PDFDict){for(const [key,item] of value.entries()){inspect(key,depth+1);inspect(item,depth+1);}}
    else if(value instanceof PDFArray){for(let i=0;i<value.size();i++)inspect(value.get(i),depth+1);}
  }
  for(const [,object] of objects)inspect(object);
  parentPort.postMessage(true);
}catch{parentPort.postMessage(false);}
