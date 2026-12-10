(function () {
  var STATUSES = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
  var REPO = 'C:\\Users\\Toast Seagers\\Documents\\Seagers.co.za\\traffic-simulator';
  var TITLE = 'Traffic Simulator project tracker';
  var LOCAL_KEY = 'traffic-sim-tracker-state';
  var state = JSON.parse(document.getElementById('state').textContent);
  var root = document.getElementById('root');
  var artifact = null;        // set when the page can save itself
  var canSave = null;         // null = unknown, true, false
  var dirty = false, timer = null, saveMsg = '';
  var filter = { status: '', model: '', owner: false, q: '' };
  var open = {};              // which <details> are open, kept across re-renders

  // A browser-only copy, used when the page cannot publish itself.
  try {
    var local = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (local && local.base === state.updated && local.tasks) {
      state.tasks.forEach(function (t) { var l = local.tasks[t.id]; if (l) { t.status = l.status; t.note = l.note; } });
    }
  } catch (e) {}

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function byId(id) { return state.tasks.filter(function (t) { return t.id === id; })[0]; }
  function waitingOn(t) { return (t.deps || []).filter(function (d) { var x = byId(d); return x && x.status !== 'done'; }); }
  function count(list, s) { return list.filter(function (t) { return t.status === s; }).length; }

  // Small Markdown renderer for the brief text: escape first, then add a few inline styles.
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  function md(text) {
    var out = [], lines = text.split('\n'), i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (/^```/.test(line)) {
        var code = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); i++; continue;
      }
      if (/^\s*\|/.test(line)) {
        var rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        rows = rows.filter(function (r) { return !/^\s*\|[\s:|-]+\|\s*$/.test(r); });
        out.push('<div class="scroll"><table>' + rows.map(function (r, n) {
          var cells = r.trim().replace(/^\||\|$/g, '').split('|');
          return '<tr>' + cells.map(function (c) { return (n ? '<td>' : '<th>') + inline(c.trim()) + (n ? '</td>' : '</th>'); }).join('') + '</tr>';
        }).join('') + '</table></div>');
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s/.test(line)) {
        var items = [], ordered = /^\s*\d+\./.test(line);
        while (i < lines.length && (/^\s*([-*]|\d+\.)\s/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          var m = lines[i].match(/^(\s*)(?:[-*]|\d+\.)\s+(.*)$/);
          if (m) items.push({ depth: Math.min(2, Math.floor(m[1].length / 2)), text: m[2] });
          else items[items.length - 1].text += ' ' + lines[i].trim();
          i++;
        }
        var tag = ordered ? 'ol' : 'ul';
        out.push('<' + tag + '>' + items.map(function (it) { return '<li class="d' + it.depth + '">' + inline(it.text) + '</li>'; }).join('') + '</' + tag + '>');
        continue;
      }
      var h = line.match(/^(#{2,6})\s+(.*)$/);
      if (h) { out.push('<h4>' + inline(h[2]) + '</h4>'); i++; continue; }
      if (/^\s*>/.test(line)) { out.push('<blockquote>' + inline(line.replace(/^\s*>\s?/, '')) + '</blockquote>'); i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (!line.trim()) { i++; continue; }
      var para = [];
      while (i < lines.length && lines[i].trim() && !/^(\s*([-*]|\d+\.)\s|```|\s*\||#{2,6}\s|\s*>|\s*-{3,}\s*$)/.test(lines[i])) para.push(lines[i++]);
      out.push('<p>' + inline(para.join(' ')) + '</p>');
    }
    return out.join('');
  }

  function details(key, label, text) {
    if (!text) return null;
    var d = el('details', { class: 'more', open: open[key] ? 'open' : false, ontoggle: function (e) { open[key] = e.currentTarget.open; } },
      [el('summary', { text: label })]);
    var body = el('div', { class: 'md' }); body.innerHTML = md(text);  // md() escapes all text first
    d.appendChild(body);
    return d;
  }

  function bar(list) {
    var n = list.length || 1;
    return el('div', { class: 'bar', role: 'img', 'aria-label': count(list, 'done') + ' of ' + list.length + ' done' }, ['done', 'doing', 'blocked'].map(function (s) {
      var i = el('i', { class: 's-' + s }); i.style.width = (100 * count(list, s) / n) + '%'; return i;
    }));
  }

  // The summary drawn as a signal head: red blocked, amber in progress, green done.
  function signal(all) {
    var lamps = [['blocked', 'Blocked'], ['doing', 'In progress'], ['done', 'Done']];
    return el('div', { class: 'signal', role: 'img', 'aria-label': lamps.map(function (l) { return count(all, l[0]) + ' ' + l[1].toLowerCase(); }).join(', ') }, lamps.map(function (l) {
      var c = count(all, l[0]);
      return el('div', { class: 'lamp l-' + l[0] + (c ? ' on' : '') }, [el('b', { class: 'num', text: String(c) }), el('span', { text: l[1] })]);
    }));
  }

  function prompt(t) {
    var b = state.briefs.filter(function (x) { return x.id === t.brief; })[0];
    return 'Work on task ' + t.id + ' (' + t.title + ') in the Traffic Simulator repo at ' + REPO + '.\n' +
      'First read docs/handoff/00-README.md for the ground rules, then the task itself in docs/handoff/' + b.file + '.\n' +
      'Do only this task. Meet its "Done when" check and report exactly what you verified and what you did not.' +
      ((t.deps || []).length ? '\nIt depends on: ' + t.deps.join(', ') + '. Stop and say so if any of those is not done.' : '') +
      (t.design ? '\nThis task changes what users see: invoke the frontend-design skill (frontend-design:frontend-design) before designing or writing UI code, and follow ground rule 12.' : '') +
      (t.owner ? '\nThis task needs a decision or action from the owner (Toast). Ask before doing anything irreversible.' : '');
  }

  function changed() {
    state.updated = new Date().toISOString();
    dirty = true;
    try {
      var m = {}; state.tasks.forEach(function (t) { m[t.id] = { status: t.status, note: t.note }; });
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ base: state.updated, tasks: m }));
    } catch (e) {}
    clearTimeout(timer);
    if (artifact) { saveMsg = 'Saving…'; timer = setTimeout(save, 1500); }
    render();
  }

  function buildDoc() {
    var css = document.getElementById('css').textContent;
    var js = document.getElementById('app').textContent;
    var fonts = document.getElementById('fonts').outerHTML;
    var search = document.querySelector('meta[name="claude:search"]');
    var json = JSON.stringify(state).replace(/</g, '\\u003c');
    return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + TITLE + '</title>' + (search ? search.outerHTML : '') + fonts +
      '<style id="css">' + css + '</style></head><body><div id="root"></div>' +
      '<script id="state" type="application/json">' + json + '<\/script>' +
      '<script id="app">' + js + '<\/script></body></html>';
  }

  function save() {
    if (!artifact || !dirty) return;
    dirty = false;
    artifact.publish(buildDoc()).then(function () { saveMsg = 'Saved'; render(); }, function (err) {
      var code = String((err && (err.code || err.message)) || err);
      if (/not_granted|not_writer/.test(code)) { canSave = false; artifact = null; saveMsg = ''; }
      else if (/conflict/.test(code)) { saveMsg = 'Someone else saved first. Reloading their version.'; }
      else { saveMsg = 'Could not save: ' + code; dirty = true; }
      render();
    });
  }

  function taskRow(t) {
    var wait = waitingOn(t);
    var sel = el('select', { class: 'status', id: 'st-' + t.id, 'aria-label': 'Status of ' + t.id, onchange: function (e) { t.status = e.target.value; changed(); } },
      STATUSES.map(function (s) { return el('option', { value: s[0], text: s[1], selected: t.status === s[0] ? 'selected' : false }); }));
    var copy = el('button', { class: 'btn', type: 'button', text: 'Copy agent prompt', onclick: function (e) {
      var b = e.currentTarget;
      navigator.clipboard.writeText(prompt(t)).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Copy failed'; });
      setTimeout(function () { b.textContent = 'Copy agent prompt'; }, 1500);
    } });
    var note = el('input', { type: 'text', id: 'note-' + t.id, value: t.note || '', placeholder: 'Note (who has it, PR link, what is blocking)', 'aria-label': 'Note for ' + t.id,
      onchange: function (e) { t.note = e.target.value; changed(); } });
    return el('div', { class: 'task s-' + t.status, id: 'task-' + t.id }, [
      el('div', { class: 'id' }, [el('i', { class: 'lamp-dot', 'aria-hidden': 'true' }), document.createTextNode(t.id)]),
      el('div', { class: 'title', text: t.title }),
      el('div', { class: 'controls' }, [sel, copy]),
      el('div', { class: 'meta' }, [
        el('span', { class: 'chip', text: 'Size ' + t.size }),
        el('span', { class: 'chip', text: t.model }),
        t.owner ? el('span', { class: 'chip owner', text: 'Needs Toast' }) : null,
        t.design ? el('span', { class: 'chip design', text: 'Design skill' }) : null,
        t.status === 'done' ? null : (wait.length ? el('span', { class: 'chip waiting', text: 'Waiting on ' + wait.join(', ') }) : el('span', { class: 'chip ready', text: 'Ready to start' }))
      ]),
      el('div', { class: 'note' }, [note]),
      el('div', { class: 'detail' }, [details('t-' + t.id, 'What to do and how to check it', t.detail)])
    ]);
  }

  function visible(t) {
    if (filter.status === 'ready' && !(t.status === 'todo' && waitingOn(t).length === 0)) return false;
    if (filter.status && filter.status !== 'ready' && t.status !== filter.status) return false;
    if (filter.model && t.model !== filter.model) return false;
    if (filter.owner && !t.owner) return false;
    if (filter.q && (t.id + ' ' + t.title + ' ' + (t.note || '') + ' ' + (t.detail || '')).toLowerCase().indexOf(filter.q) < 0) return false;
    return true;
  }

  function render() {
    var focusId = document.activeElement && document.activeElement.id;
    var all = state.tasks;
    var ready = all.filter(function (t) { return t.status === 'todo' && waitingOn(t).length === 0; });
    root.textContent = '';

    root.appendChild(el('header', { class: 'top' }, [
      el('div', { class: 'heading' }, [
        el('h1', { text: TITLE }),
        el('p', { text: 'Every task from the hand-off briefs in docs/handoff, ' + all.length + ' in ' + state.briefs.length + ' briefs. Change a status or add a note and it is saved for everyone who opens this page. Open a task to read its brief.' }),
        el('p', { class: 'muted small', text: count(all, 'done') + ' of ' + all.length + ' done. ' + ready.length + ' can start now. Last change ' + new Date(state.updated).toLocaleString() + '.' }),
        bar(all)
      ]),
      signal(all)
    ]));
    if (canSave === false) root.appendChild(el('div', { class: 'banner', text: 'This view cannot save to the shared page. Changes are kept in this browser only.' }));

    root.appendChild(el('section', { class: 'panel' }, [
      el('h2', { text: 'Ready to start now' }),
      ready.length ? el('ul', { class: 'next-list' }, ready.slice(0, 14).map(function (t) {
        return el('li', {}, [el('a', { class: 'id num', href: '#task-' + t.id, text: t.id }), el('span', { text: t.title }), el('span', { class: 'chip small', text: t.model }), t.owner ? el('span', { class: 'chip owner small', text: 'Needs Toast' }) : null]);
      })) : el('p', { class: 'muted', text: 'Nothing is unblocked. Finish something in progress.' }),
      ready.length > 14 ? el('p', { class: 'muted small', text: 'And ' + (ready.length - 14) + ' more. Choose "Ready to start" in the Show filter to see them all.' }) : null
    ]));

    var models = []; all.forEach(function (t) { if (models.indexOf(t.model) < 0) models.push(t.model); });
    root.appendChild(el('section', { class: 'filters', 'aria-label': 'Filters' }, [
      el('label', {}, [document.createTextNode('Show'), el('select', { id: 'f-status', onchange: function (e) { filter.status = e.target.value; render(); } },
        [el('option', { value: '', text: 'All' }), el('option', { value: 'ready', text: 'Ready to start', selected: filter.status === 'ready' ? 'selected' : false })]
          .concat(STATUSES.map(function (s) { return el('option', { value: s[0], text: s[1], selected: filter.status === s[0] ? 'selected' : false }); })))]),
      el('label', {}, [document.createTextNode('Model'), el('select', { id: 'f-model', onchange: function (e) { filter.model = e.target.value; render(); } },
        [el('option', { value: '', text: 'All' })].concat(models.sort().map(function (m) { return el('option', { value: m, text: m, selected: filter.model === m ? 'selected' : false }); })))]),
      el('label', {}, [el('input', { type: 'checkbox', id: 'f-owner', checked: filter.owner ? 'checked' : false, onchange: function (e) { filter.owner = e.target.checked; render(); } }), document.createTextNode('Needs Toast only')]),
      el('label', { class: 'grow' }, [document.createTextNode('Find'), el('input', { type: 'search', id: 'f-q', value: filter.q, placeholder: 'ID, words or file name', oninput: function (e) { filter.q = e.target.value.toLowerCase(); clearTimeout(render.t); render.t = setTimeout(render, 250); } })])
    ]));

    var any = false;
    state.briefs.forEach(function (b) {
      var mine = all.filter(function (t) { return t.brief === b.id; });
      var shown = mine.filter(visible);
      if (!shown.length && (filter.status || filter.model || filter.owner || filter.q)) return;
      any = true;
      root.appendChild(el('section', { class: 'brief', id: 'brief-' + b.id }, [
        el('div', { class: 'brief-head' }, [
          el('h2', { text: b.title }),
          el('span', { class: 'count num', text: count(mine, 'done') + ' of ' + mine.length + ' done' })
        ]),
        el('p', { class: 'goal', text: b.goal }),
        el('p', { class: 'file', text: 'Brief ' + b.id + ', docs/handoff/' + b.file }),
        bar(mine),
        details('b-' + b.id, 'About this brief: background, current state, decisions', b.intro)
      ].concat([el('div', { class: 'sheet' }, shown.map(taskRow))])));
    });
    if (!any) root.appendChild(el('p', { class: 'empty', text: 'No task matches these filters.' }));

    var pill = el('div', { class: 'save', role: 'status', text: saveMsg }); if (!saveMsg) pill.hidden = true;
    root.appendChild(pill);
    if (focusId) { var f = document.getElementById(focusId); if (f) { f.focus(); if (f.id === 'f-q') f.setSelectionRange(f.value.length, f.value.length); } }
  }

  render();
  if (window.claude && window.claude.use) {
    window.claude.use('artifact').then(function (a) {
      if (a) { artifact = a; canSave = true; if (dirty) { saveMsg = 'Saving…'; timer = setTimeout(save, 1500); } }
      else { canSave = false; }
      render();
    }, function () { canSave = false; render(); });
  } else { canSave = false; render(); }
})();
