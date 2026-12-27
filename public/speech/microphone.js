class DeskInput extends AudioWorkletProcessor {
  constructor() {super();this.slab=new Float32Array(2048);this.pos=0}
  process(inputs,outputs) {
    const mic=inputs[0]?.[0];if(mic)for(const x of mic) {
      this.slab[this.pos++]=x;
      if(this.pos===2048){this.port.postMessage(this.slab,[this.slab.buffer]);this.slab=new Float32Array(2048);this.pos=0}
    }
    if(outputs[0]?.[0])outputs[0][0].fill(0);
    return true;
  }
}
registerProcessor('aura-desk-mic',DeskInput);
