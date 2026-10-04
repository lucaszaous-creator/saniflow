// Destino fixo e prazo por chamada: entradas de clientes nunca escolhem o host.
export function bindRequestSignal(request, reply, {timeout=30000}={}) {
  const controller=new AbortController();
  const incoming=request.raw, outgoing=reply.raw;
  const cleanup=()=>{
    clearTimeout(timer);
    incoming.removeListener('aborted',abort);
    outgoing.removeListener('close',closed);
    outgoing.removeListener('finish',cleanup);
  };
  const abort=()=>{controller.abort();cleanup();};
  const closed=()=>{
    // IncomingMessage.close also fires after a complete POST body. Only a
    // disconnected client before finishing the response cancels the work.
    if(!outgoing.writableFinished)controller.abort();
    cleanup();
  };
  const timer=setTimeout(()=>{
    controller.abort(new DOMException('Prazo da requisição excedido.','TimeoutError'));
    cleanup();
  },timeout);
  timer.unref?.();
  incoming.once('aborted',abort);
  outgoing.once('close',closed);
  outgoing.once('finish',cleanup);
  if(incoming.aborted||outgoing.destroyed&&!outgoing.writableFinished)abort();
  return controller.signal;
}

export function scopedFetch(origin, fetchImplementation, {timeout=10000, signal}={}) {
  const allowedOrigin=new URL(origin).origin;
  return async(input, options={})=>{
    const target=new URL(input instanceof Request?input.url:input);
    if(target.origin!==allowedOrigin||target.username||target.password){
      throw new Error('Destino de serviço não permitido.');
    }
    const signals=[AbortSignal.timeout(timeout),signal,options.signal,input instanceof Request?input.signal:null].filter(Boolean);
    return fetchImplementation(input,{...options,redirect:'error',signal:AbortSignal.any(signals)});
  };
}
