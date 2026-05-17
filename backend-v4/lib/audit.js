'use strict';
const fs = require('fs');
const path = require('path');
class Audit {
  constructor(dir){
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, `audit-${new Date().toISOString().slice(0,10)}.log`);
    this.stream = fs.createWriteStream(this.file, { flags: 'a' });
  }
  write(entry){
    const line = JSON.stringify({ ts: Date.now(), ...entry }) + '\n';
    try { this.stream.write(line); } catch {}
  }
  close(){ try { this.stream.end(); } catch {} }
}
module.exports = { Audit };
