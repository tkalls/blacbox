// Works out each koi frame off the page's thread (about 25 ms on the TV), so animations on the page never wait for it.
importScripts('koi-core.js');
onmessage = (e) => {
  const packed = self.BlacboxKoi.pack(self.BlacboxKoi.field(e.data.p).cells);
  postMessage({ gen: e.data.gen, packed }, [packed.buffer]);
};
