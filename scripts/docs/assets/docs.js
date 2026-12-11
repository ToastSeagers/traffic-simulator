/* Search over page titles and headings, and the contents list on narrow screens (DOC-13). The guide
   works without this file: the contents list links every page. The form is hidden in the HTML and
   shown here. */
(function () {
    var form = document.querySelector('.search');
    if (!form || !window.fetch) return;
    var input = form.querySelector('input');
    var list = form.querySelector('.search-results');
    var index = null;
    var selected = -1;

    function load() {
        if (index) return Promise.resolve(index);
        return fetch(form.getAttribute('data-index') || 'search-index.json')
            .then(function (r) {
                return r.json();
            })
            .then(function (data) {
                index = data;
                return data;
            });
    }

    function find(query) {
        var terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        var hits = [];
        index.forEach(function (page) {
            var title = page.t.toLowerCase();
            var pageHit = terms.every(function (t) {
                return title.indexOf(t) >= 0;
            });
            if (pageHit) hits.push({ score: 0, title: page.t, url: page.u, sub: '' });
            page.h.forEach(function (h) {
                var text = h[0].toLowerCase();
                var all = terms.every(function (t) {
                    return text.indexOf(t) >= 0 || title.indexOf(t) >= 0;
                });
                if (all && !(pageHit && text === title)) {
                    hits.push({ score: 1, title: h[0], url: page.u + '#' + h[1], sub: page.t });
                }
            });
        });
        hits.sort(function (a, b) {
            return a.score - b.score;
        });
        return hits.slice(0, 12);
    }

    function show(hits, query) {
        list.textContent = '';
        selected = -1;
        if (!query) {
            list.hidden = true;
            return;
        }
        if (hits.length === 0) {
            var none = document.createElement('li');
            none.className = 'none';
            none.textContent = 'Nothing found. Try one word, or use the contents list.';
            list.appendChild(none);
        }
        hits.forEach(function (hit) {
            var li = document.createElement('li');
            var a = document.createElement('a');
            a.href = hit.url;
            a.textContent = hit.title;
            if (hit.sub) {
                var small = document.createElement('small');
                small.textContent = 'in ' + hit.sub;
                a.appendChild(small);
            }
            li.appendChild(a);
            list.appendChild(li);
        });
        list.hidden = false;
    }

    function move(by) {
        var links = list.querySelectorAll('a');
        if (!links.length) return;
        if (selected >= 0) links[selected].removeAttribute('aria-selected');
        selected = (selected + by + links.length) % links.length;
        links[selected].setAttribute('aria-selected', 'true');
        links[selected].scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('input', function () {
        var query = input.value.trim();
        load().then(function () {
            show(query ? find(query) : [], query);
        });
    });
    input.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            move(1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            move(-1);
        } else if (event.key === 'Escape') {
            input.value = '';
            list.hidden = true;
        }
    });
    form.addEventListener('submit', function (event) {
        event.preventDefault();
        var links = list.querySelectorAll('a');
        var target = links[selected >= 0 ? selected : 0];
        if (target) window.location.href = target.href;
    });
    document.addEventListener('click', function (event) {
        if (!form.contains(event.target)) list.hidden = true;
    });
    form.hidden = false;

    // On a narrow screen the contents list starts closed so the page comes first.
    var contents = document.querySelector('.contents');
    if (contents && window.matchMedia && !window.matchMedia('(min-width: 62rem)').matches) {
        contents.removeAttribute('open');
    }
})();
