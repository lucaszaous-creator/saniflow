// Destino fixo e prazo por chamada: entradas de clientes nunca escolhem o host.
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
