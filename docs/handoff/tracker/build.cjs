// Builds docs/handoff/tracker/index.html from tasks.json, the briefs (../NN-*.md), tracker.css and tracker.js.
// Run: node docs/handoff/tracker/build.cjs
// Statuses come from status.json ({ "ID": ["todo|doing|blocked|done", "note"] }). The published tracker holds the
// live statuses, so before rebuilding, copy them from the live page into status.json (see 00-README.md).
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const handoff = path.join(dir, '..');
const TITLE = 'Traffic Simulator project tracker';
const SEARCH = 'A project tracker for the Traffic Simulator rework: every hand-off task grouped by brief, with a status, a note and a button that copies a ready-made prompt for an AI agent. Shows what is ready to start, what is waiting on what, and progress per brief. Like a kanban board or task list, laid out as a signal timing sheet.';

const src = JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'));
const css = fs.readFileSync(path.join(dir, 'tracker.css'), 'utf8');
const js = fs.readFileSync(path.join(dir, 'tracker.js'), 'utf8');
const statusFile = path.join(dir, 'status.json');
const saved = fs.existsSync(statusFile) ? JSON.parse(fs.readFileSync(statusFile, 'utf8')) : {};
const warnings = [];
const design = new Set(src.design || []);

// Split a brief into its introduction (everything before the first task) and one block of markdown per task.
function readBrief(b) {
  const file = path.join(handoff, b.file);
  if (!fs.existsSync(file)) { warnings.push('missing brief ' + b.file); return { intro: '', tasks: {} }; }
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const parts = text.split(/^### ([A-Z]+-\d+)\b[^\n]*\n/m);
  const intro = parts[0].replace(/^# [^\n]*\n/, '').replace(/\n## Tasks\s*$/, '').trim();
  const tasks = {};
  for (let i = 1; i < parts.length; i += 2) {
    // A task ends at the next task or at the next level-2 heading (which then belongs to no task).
    tasks[parts[i]] = parts[i + 1].split(/^## /m)[0].trim();
  }
  return { intro, tasks };
}

const briefs = [];
const tasks = [];
src.briefs.forEach(b => {
  const parsed = readBrief(b);
  briefs.push({ id: b.id, file: b.file, title: b.title, goal: b.goal, intro: parsed.intro });
  const listed = new Set();
  b.tasks.forEach(([id, title, size, model, deps, owner]) => {
    listed.add(id);
    if (!parsed.tasks[id] && fs.existsSync(path.join(handoff, b.file))) warnings.push(id + ' has no section in ' + b.file);
    tasks.push({ id, brief: b.id, title, size, model, deps, owner, design: design.has(id),
      status: (saved[id] || [])[0] || 'todo', note: (saved[id] || [])[1] || '', detail: parsed.tasks[id] || '' });
  });
  Object.keys(parsed.tasks).forEach(id => { if (!listed.has(id)) warnings.push(b.file + ' has task ' + id + ' that is not in tasks.json'); });
});

const ids = new Set(tasks.map(t => t.id));
if (ids.size !== tasks.length) throw new Error('duplicate task id');
tasks.forEach(t => t.deps.forEach(d => { if (!ids.has(d)) throw new Error(t.id + ' depends on unknown ' + d); }));
design.forEach(id => { if (!ids.has(id)) throw new Error('design list names unknown task ' + id); });
// A dependency cycle would leave tasks waiting forever.
const seen = {};
function visit(id, trail) {
  if (seen[id] === 2) return;
  if (seen[id] === 1) throw new Error('dependency cycle: ' + trail.concat(id).join(' -> '));
  seen[id] = 1;
  tasks.find(t => t.id === id).deps.forEach(d => visit(d, trail.concat(id)));
  seen[id] = 2;
}
tasks.forEach(t => visit(t.id, []));
if (/<\/style/i.test(css) || /<\/script/i.test(js)) throw new Error('css/js must not contain a closing tag');

const state = { updated: new Date().toISOString(), briefs, tasks };
const fonts = '<link id="fonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Overpass:wght@400;600;800&display=swap">';
const html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>' + TITLE + '</title><meta name="claude:search" content="' + SEARCH + '">' + fonts +
  '<style id="css">' + css + '</style></head><body><div id="root"></div>' +
  '<script id="state" type="application/json">' + JSON.stringify(state).replace(/</g, '\\u003c') + '</script>' +
  '<script id="app">' + js + '</script></body></html>';

fs.writeFileSync(path.join(dir, 'index.html'), html);
console.log('Built index.html: ' + tasks.length + ' tasks in ' + briefs.length + ' briefs, ' + Math.round(html.length / 1024) + ' KB');
warnings.forEach(w => console.warn('WARNING: ' + w));
