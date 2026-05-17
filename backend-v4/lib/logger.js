'use strict';
let chalk;
try { chalk = require('chalk'); } catch { chalk = new Proxy({}, { get: () => (s)=>s }); }
const LEVELS = { error:0, warn:1, info:2, verbose:3, debug:4 };
const LEVEL = LEVELS[(process.env.LOG_LEVEL||'info').toLowerCase()] ?? 2;
function ts(){ return new Date().toISOString(); }
function fmt(level, tag, args){ return [`[${ts()}]`, level, tag ? `(${tag})` : '', ...args]; }
const make = (tag) => ({
  error: (...a)=> LEVEL>=0 && console.error(...fmt(chalk.red('ERROR'), tag, a)),
  warn:  (...a)=> LEVEL>=1 && console.warn(...fmt(chalk.yellow('WARN '), tag, a)),
  info:  (...a)=> LEVEL>=2 && console.log(...fmt(chalk.cyan('INFO '), tag, a)),
  verbose:(...a)=> LEVEL>=3 && console.log(...fmt(chalk.gray('VERB '), tag, a)),
  debug: (...a)=> LEVEL>=4 && console.log(...fmt(chalk.magenta('DEBUG'), tag, a)),
  child: (sub)=> make(tag ? `${tag}/${sub}` : sub),
});
module.exports = make();
module.exports.make = make;
