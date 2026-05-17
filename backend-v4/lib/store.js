'use strict';
const fs = require('fs');
const path = require('path');

class Store {
  constructor(dir){
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'db.json');
    this.tmp  = path.join(this.dir, 'db.json.tmp');
    this.bak  = path.join(this.dir, 'db.bak.json');
    this.queue = Promise.resolve();
    this.pending = false;
    this.data = this._load();
  }
  _load(){
    try { return JSON.parse(fs.readFileSync(this.file,'utf8')); }
    catch {
      try { return JSON.parse(fs.readFileSync(this.bak,'utf8')); }
      catch { return {}; }
    }
  }
  ensure(shape){
    for (const [k,v] of Object.entries(shape)) if (this.data[k] === undefined) this.data[k] = v;
    return this.data;
  }
  /* coalesced async write with atomic rename */
  save(){
    if (this.pending) return this.queue;
    this.pending = true;
    this.queue = this.queue.then(() => new Promise((resolve)=>{
      this.pending = false;
      const json = JSON.stringify(this.data);
      fs.writeFile(this.tmp, json, (err)=>{
        if (err) { console.error('store write tmp', err); return resolve(); }
        try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.bak); } catch {}
        fs.rename(this.tmp, this.file, (e2)=>{ if (e2) console.error('store rename', e2); resolve(); });
      });
    }));
    return this.queue;
  }
  saveSync(){
    try {
      const json = JSON.stringify(this.data);
      fs.writeFileSync(this.tmp, json);
      try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.bak); } catch {}
      fs.renameSync(this.tmp, this.file);
    } catch (e) { console.error('store saveSync', e); }
  }
}
module.exports = { Store };
