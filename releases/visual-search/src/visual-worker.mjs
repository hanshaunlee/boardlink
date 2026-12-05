let workerMatcher;
self.onmessage=event=>{
  try {
    const {first,second,pixels,time}=event.data;
    if (first) {
      workerMatcher=prepareFrameMatcher(first,second);
      self.postMessage({value:!!workerMatcher});
    } else {
      self.postMessage({value:workerMatcher(pixels,time)});
    }
  } catch(error) {
    self.postMessage({error:error.message});
  }
};
