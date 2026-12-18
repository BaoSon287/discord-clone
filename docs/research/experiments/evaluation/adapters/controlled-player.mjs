// Intentionally no access to snapshots, socket, server time or desired position.
export function controlled({ now, later, ppm, latency, mount, hold }) {
  return class Player {
    constructor(node, options) {
      this.events = options.events;
      this.iframe = mount(node);
      this.id = options.videoId;
      this.state = 5;
      this.at = now();
      this.position = 0;
      this.serial = 0;
      later(() => { if (!this.closed) this.events.onReady({target:this}); }, latency);
    }
    getDuration() { return this.id === "LXb3EKWsInQ" ? 314 : 1344; }
    getVideoUrl() { return "https://youtu.be/" + this.id; }
    getPlayerState() { return this.state; }
    getIframe() { return this.iframe; }
    getCurrentTime() {
      const elapsed = this.state === 1 ? (now()-this.at)*(1+ppm/1e6)/1000 : 0;
      return Math.min(this.getDuration(),this.position+elapsed);
    }
    change(state, position=this.getCurrentTime()) {
      this.at = now();
      this.position = position;
      this.state = state;
      this.events.onStateChange({data:state,target:this});
    }
    enqueue(fn, delay=latency) {
      const id=++this.serial;
      later(()=>{if(!this.closed && id===this.serial) fn();},delay);
    }
    cueVideoById({videoId,startSeconds}) {
      this.id=videoId;
      this.enqueue(()=>this.change(5,startSeconds));
    }
    loadVideoById({videoId,startSeconds}) {
      this.id=videoId;
      this.buffer(startSeconds,1);
    }
    buffer(position,state) {
      const until=hold();
      this.change(3,position);
      this.enqueue(()=>this.change(state),Math.max(0,until-now())+latency);
    }
    seekTo(seconds) { this.buffer(seconds,this.state===1?1:2); }
    playVideo() { this.enqueue(()=>this.change(1)); }
    pauseVideo() { this.enqueue(()=>this.change(2)); }
    destroy() { this.closed=true; this.iframe.remove(); }
  };
}
