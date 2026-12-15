export function debounce<Context, Args extends unknown[]>(func:(this:Context,...args:Args)=>unknown, wait:number) {
  let timeout:ReturnType<typeof setTimeout>|undefined;
  return function(this:Context,...args:Args){
    clearTimeout(timeout);
    timeout=setTimeout(()=>func.apply(this,args),wait);
  };
}
