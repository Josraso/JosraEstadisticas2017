/*
 * josraestadisticas - Panel de estadísticas de ventas (FacturaScripts 2017).
 * Lee las ventas por AJAX y hace los cálculos en el navegador.
 * @author josra
 */
(function ($) {
    'use strict';

    // Si el archivo se carga dos veces, cada evento se ataría dos veces (un clic abriría y cerraría a la vez)
    if (window.JOSRAEST_INIT) {
        return;
    }
    window.JOSRAEST_INIT = true;

    var root = $('#jest');
    if (!root.length) {
        return;
    }

    var URL = String(root.data('url'));
    var ADMIN = String(root.data('admin')) === '1';
    var MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    var MES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var C_A = '#b0bec5', C_B = '#337ab7';

    var fInt = new Intl.NumberFormat('es-ES', {maximumFractionDigits: 0});
    var fDec = new Intl.NumberFormat('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    var fEur = new Intl.NumberFormat('es-ES', {style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2});
    var fEur0 = new Intl.NumberFormat('es-ES', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0});

    var S = {
        medida: 'base', series: null, cats: null, marca: '', prod: '',
        pv: 'cat', cv: 'top', pq: '', cq: '',
        psort: {k: 'b', d: -1}, csort: {k: 'b', d: -1}
    };
    var CAT = null;          // {refs: {ref: [producto, categoria, marca, id_categoria]}, cats: {id: {...}}, otros: {}}
    var TREE = {open: {}, q: ''};
    var settingDates = false;
    var DATA = {A: null, B: null};
    var PER = {A: null, B: null}; // {d0: Date, d1: Date}
    var charts = {};
    var current = {prod: [], cli: [], pcols: [], ccols: []};

    /* ---------------- utilidades ---------------- */

    function esc(t) {
        return String(t === null || t === undefined ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function dmy(d) { return pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + '-' + d.getFullYear(); }
    function dmyShort(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
    function parseDmy(s) {
        var m = /^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/.exec($.trim(s || ''));
        if (!m) { return null; }
        var d = new Date(+m[3], +m[2] - 1, +m[1]);
        return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? d : null;
    }
    function dim(y, m) { return new Date(y, m + 1, 0).getDate(); }
    function shiftYear(d, n) {
        var y = d.getFullYear() + n, m = d.getMonth();
        return new Date(y, m, Math.min(d.getDate(), dim(y, m)));
    }
    function sum(list, f) { var s = 0; for (var i = 0; i < list.length; i++) { s += f(list[i]); } return s; }
    function money() { return S.medida === 'uds' ? 'base' : S.medida; }
    function fmt(v, m) {
        m = m || S.medida;
        if (m === 'uds') { return fInt.format(Math.round(v * 100) / 100); }
        return fEur.format(v);
    }
    function fmtShort(v, m) {
        m = m || S.medida;
        return m === 'uds' ? fInt.format(v) : fEur0.format(v);
    }
    function pct(a, b) {
        if (!a) { return b ? 'nuevo' : '—'; }
        var v = (b / a - 1) * 100;
        return (v > 0 ? '+' : '') + fInt.format(v) + ' %';
    }
    function pctNum(a, b) { return a ? (b / a - 1) * 100 : null; }
    function cls(a, b) { return b > a ? 'jest-up' : (b < a ? 'jest-dn' : ''); }
    function difTxt(a, b, m) { var d = b - a; return (d > 0 ? '+' : '') + fmt(d, m); }
    function medidaTxt(m) {
        m = m || S.medida;
        return m === 'uds' ? 'unidades' : (m === 'total' ? 'total con IVA' : 'base imponible');
    }
    function perTxt(p) { return dmyShort(p.d0) + ' – ' + dmyShort(p.d1); }

    function msg(type, html) {
        $('#jest-msg').html(html ? '<div class="alert alert-' + type + '">' + html + '</div>' : '');
    }

    /* ---------------- periodos ---------------- */

    function minDate(a, b) { return a < b ? a : b; }
    function today() { var t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
    /* Fecha final de un tramo con los mismos días que [start, end] pero empezando en newStart */
    function sameSpan(start, end, newStart) {
        var days = Math.round((end - start) / 86400000);
        return new Date(newStart.getFullYear(), newStart.getMonth(), newStart.getDate() + days);
    }

    /* Mes contra mes o trimestre contra trimestre, elegidos a mano */
    var PICK = {mode: ''};
    function pickRange(mode, idx, year) {
        if (mode === 'qq') { return {d0: new Date(year, idx * 3, 1), d1: new Date(year, idx * 3 + 3, 0)}; }
        return {d0: new Date(year, idx, 1), d1: new Date(year, idx + 1, 0)};
    }
    function fillPick(mode) {
        var t = today(), y = t.getFullYear(), m = t.getMonth();
        var names = mode === 'qq' ? ['1.er trimestre', '2.º trimestre', '3.er trimestre', '4.º trimestre'] : MES_L;
        ['#jest-pa', '#jest-pb'].forEach(function (id) {
            var sel = $(id).empty();
            names.forEach(function (n, i) { sel.append($('<option>').val(i).text(n.charAt(0).toUpperCase() + n.slice(1))); });
        });
        ['#jest-pay', '#jest-pby'].forEach(function (id) {
            var sel = $(id).empty();
            for (var yy = y; yy >= y - 6; yy--) { sel.append($('<option>').val(yy).text(yy)); }
        });
        // por defecto: el actual contra el anterior
        var cur = mode === 'qq' ? Math.floor(m / 3) : m, n = mode === 'qq' ? 4 : 12;
        var prev = cur - 1, prevY = y;
        if (prev < 0) { prev = n - 1; prevY = y - 1; }
        $('#jest-pb').val(cur); $('#jest-pby').val(y);
        $('#jest-pa').val(prev); $('#jest-pay').val(prevY);
        $('#jest-pick-t').text(mode === 'qq' ? 'Trimestre contra trimestre' : 'Mes contra mes');
    }
    function applyPick() {
        var mode = PICK.mode, t = today();
        var A = pickRange(mode, +$('#jest-pa').val(), +$('#jest-pay').val());
        var B = pickRange(mode, +$('#jest-pb').val(), +$('#jest-pby').val());
        if (A.d0 > t || B.d0 > t) {
            msg('warning', 'Uno de los periodos elegidos todavía no ha empezado.');
            return;
        }
        // si uno de los dos está en curso, los dos se cortan al mismo tramo
        var cut = null;
        [A, B].forEach(function (p) { if (p.d1 > t) { p.d1 = t; cut = Math.round((t - p.d0) / 86400000); } });
        if (cut !== null) {
            [A, B].forEach(function (p) {
                var e = new Date(p.d0.getFullYear(), p.d0.getMonth(), p.d0.getDate() + cut);
                if (e < p.d1) { p.d1 = e; }
            });
        }
        setDates({a0: A.d0, a1: A.d1, b0: B.d0, b1: B.d1});
        load();
    }

    function atajo(code) {
        var t = new Date();
        t = new Date(t.getFullYear(), t.getMonth(), t.getDate());
        var y = t.getFullYear(), m = t.getMonth(), b0, b1;
        if (code === 'mtd') {
            b0 = new Date(y, m, 1); b1 = t;
        } else if (code === 'qtd') {
            b0 = new Date(y, Math.floor(m / 3) * 3, 1); b1 = t;
        } else if (code === 'mprev') {
            b0 = new Date(y, m - 1, 1); b1 = new Date(y, m, 0);
            return {a0: shiftYear(b0, -1), a1: new Date(b0.getFullYear() - 1, b0.getMonth() + 1, 0), b0: b0, b1: b1};
        } else if (code === 'yprev') {
            return {a0: new Date(y - 2, 0, 1), a1: new Date(y - 2, 11, 31), b0: new Date(y - 1, 0, 1), b1: new Date(y - 1, 11, 31)};
        } else if (code === 'mtdp') {
            // este mes hasta hoy y el mismo tramo del mes anterior
            b0 = new Date(y, m, 1); b1 = t;
            var pa0 = new Date(y, m - 1, 1);
            return {a0: pa0, a1: minDate(sameSpan(b0, b1, pa0), new Date(y, m, 0)), b0: b0, b1: b1};
        } else if (code === 'mprevp') {
            // mes anterior completo y el mes de antes
            return {a0: new Date(y, m - 2, 1), a1: new Date(y, m - 1, 0), b0: new Date(y, m - 1, 1), b1: new Date(y, m, 0)};
        } else if (code === 'qtdp') {
            // este trimestre hasta hoy y el mismo tramo del trimestre anterior
            var q0 = Math.floor(m / 3) * 3;
            b0 = new Date(y, q0, 1); b1 = t;
            var qa0 = new Date(y, q0 - 3, 1);
            return {a0: qa0, a1: minDate(sameSpan(b0, b1, qa0), new Date(y, q0, 0)), b0: b0, b1: b1};
        } else if (code === 'qprevp') {
            // trimestre anterior completo y el de antes
            var q1 = Math.floor(m / 3) * 3;
            return {a0: new Date(y, q1 - 6, 1), a1: new Date(y, q1 - 3, 0), b0: new Date(y, q1 - 3, 1), b1: new Date(y, q1, 0)};
        } else {
            b0 = new Date(y, 0, 1); b1 = t;
        }
        return {a0: shiftYear(b0, -1), a1: shiftYear(b1, -1), b0: b0, b1: b1};
    }

    function setDates(p) {
        // El datepicker de FacturaScripts 2017 guarda su propia fecha y la vuelve a escribir
        // al cerrarse: se actualiza también por dentro para que no pise las fechas nuevas.
        settingDates = true;
        [['#jest-a0', p.a0], ['#jest-a1', p.a1], ['#jest-b0', p.b0], ['#jest-b1', p.b1]].forEach(function (x) {
            var el = $(x[0]), txt = dmy(x[1]);
            if (el.data('datepicker')) {
                el.datepicker('hide');
                el.val(txt);
                el.datepicker('update', txt);
            } else {
                el.val(txt);
            }
        });
        settingDates = false;
    }

    function readDates() {
        var a0 = parseDmy($('#jest-a0').val()), a1 = parseDmy($('#jest-a1').val());
        var b0 = parseDmy($('#jest-b0').val()), b1 = parseDmy($('#jest-b1').val());
        if (!a0 || !a1 || !b0 || !b1) {
            throw new Error('Alguna fecha no es válida. Usa el formato dd-mm-aaaa en las cuatro fechas.');
        }
        if (a1 < a0 || b1 < b0) {
            throw new Error('En cada periodo, la fecha final tiene que ser igual o posterior a la inicial.');
        }
        return {A: {d0: a0, d1: a1}, B: {d0: b0, d1: b1}};
    }

    /* ---------------- carga de datos ---------------- */

    function getJSON(params) {
        return $.ajax({url: URL + (URL.indexOf('?') >= 0 ? '&' : '?') + $.param(params), dataType: 'json', cache: false, timeout: 300000})
            .then(function (r) {
                if (!r || !r.ok) {
                    return $.Deferred().reject(null, 'app', r && r.error ? r.error : 'Respuesta vacía del servidor.').promise();
                }
                return r;
            });
    }

    function ajaxError(xhr, status, err) {
        if (status === 'app') { return err; }
        if (status === 'parsererror') {
            return 'El servidor no ha devuelto datos válidos. Suele ser un aviso o error de PHP: míralo en el registro de errores de FacturaScripts.';
        }
        if (status === 'timeout') {
            return 'El servidor ha tardado demasiado. Prueba con periodos más cortos.';
        }
        return 'No se han podido cargar los datos (' + (xhr && xhr.status ? 'error ' + xhr.status : status) + ').';
    }

    function load() {
        var per;
        try {
            per = readDates();
        } catch (e) {
            msg('warning', esc(e.message));
            return;
        }
        msg('', '');
        root.addClass('loading');
        var reqs = [
            getJSON({ajax: 'datos', d0: iso(per.A.d0), d1: iso(per.A.d1)}),
            getJSON({ajax: 'datos', d0: iso(per.B.d0), d1: iso(per.B.d1)})
        ];
        if (!CAT) {
            reqs.push(getJSON({ajax: 'catalogo'}));
        }
        $.when.apply($, reqs).then(function (ra, rb, rc) {
            PER = per;
            if (rc) {
                var otros = {};
                (rc.otros || []).forEach(function (r) { otros[String(r).toUpperCase()] = true; });
                var cats = {};
                (rc.cats || []).forEach(function (c) {
                    cats[String(c[0])] = {id: String(c[0]), parent: String(c[1]), name: c[2], active: !!c[3], depth: +c[4]};
                });
                CAT = {refs: rc.refs || {}, cats: cats, otros: otros};
            }
            DATA.A = prepare(ra);
            DATA.B = prepare(rb);
            root.removeClass('loading');
            $('#jest-sub').text('A: ' + perTxt(PER.A) + ' · B: ' + perTxt(PER.B));
            render();
        }, function (xhr, status, err) {
            root.removeClass('loading');
            msg('danger', esc(ajaxError(xhr, status, err)));
        });
    }

    /* Convierte las filas del servidor en objetos con su clasificación */
    function prepare(r) {
        var p = [], descByRef = {};
        r.p.forEach(function (x) {
            var ref = x[3], desc = x[4];
            var otrosRef = ref !== '' && CAT.otros[ref.toUpperCase()];
            var prodRef = ref !== '' && !otrosRef;
            var kind;
            if (x[2] === 1) {
                kind = prodRef ? 'devp' : 'devo';
            } else if (!prodRef) {
                kind = x[6] < 0 ? 'dto' : 'otros';
            } else {
                kind = x[6] < 0 ? 'dto' : 'prod';
            }
            var info = prodRef ? CAT.refs[ref] : null;
            if (prodRef && !descByRef[ref]) { descByRef[ref] = desc; }
            var catId = '', catName = '';
            if (info) {
                if (info[3] && CAT.cats[String(info[3])]) {
                    catId = String(info[3]);
                    catName = CAT.cats[catId].name;
                } else if (info[1]) {
                    catId = 'n:' + info[1];
                    catName = info[1];
                } else {
                    catId = 'nocat';
                    catName = 'Sin categoría';
                }
            } else if (prodRef) {
                catId = 'sin';
                catName = 'Sin catalogar';
            }
            p.push({
                fecha: x[0], ym: x[0].substr(0, 7), serie: x[1], rect: x[2], ref: ref, desc: desc, kind: kind,
                catalog: !!info,
                cat: catName, catId: catId,
                prod: info ? (info[0] || ref) : (prodRef ? (desc || ref) : ''),
                marca: info ? (info[2] || 'Sin marca') : (prodRef ? 'Sin catalogar' : ''),
                cant: x[5], base: x[6], total: x[7], dtolin: x[8]
            });
        });
        var c = r.c.map(function (x) {
            return {fecha: x[0], ym: x[0].substr(0, 7), serie: x[1], rect: x[2], cod: x[3], nombre: x[4], prov: x[5] || 'Sin provincia', base: x[6], total: x[7], nfac: x[8]};
        });
        return {p: p, c: c, descByRef: descByRef};
    }

    /* ---------------- filtros ---------------- */

    function isProdKind(r) { return r.kind === 'prod' || r.kind === 'devp'; }
    function passSerie(r) { return !S.series || S.series[r.serie] === true; }
    function passProd(r, skip) {
        if (skip === 'all') { return true; }
        return (skip === 'cat' || !S.cats || S.cats[r.catId] === true)
            && (skip === 'marca' || !S.marca || r.marca === S.marca)
            && (skip === 'prod' || !S.prod || r.prod === S.prod);
    }
    function prodRows(per, skip) {
        return DATA[per].p.filter(function (r) { return isProdKind(r) && passSerie(r) && passProd(r, skip); });
    }
    function otherRows(per, kinds) {
        return DATA[per].p.filter(function (r) { return kinds.indexOf(r.kind) >= 0 && passSerie(r); });
    }
    function val(r, m) {
        m = m || S.medida;
        return m === 'uds' ? r.cant : (m === 'total' ? r.total : r.base);
    }
    function dtoLinea(r, m) {
        if (m === 'total' && r.base) { return r.dtolin * (r.total / r.base); }
        return r.dtolin;
    }
    function hasProdFilter() { return !!(S.cats || S.marca || S.prod); }
    function catOk(r) { return !S.cats || S.cats[r.catId] === true; }

    function fillSelect(id, values, current, all) {
        var sel = $(id);
        sel.empty().append($('<option>').val('').text(all));
        values.forEach(function (v) { sel.append($('<option>').val(v).text(v)); });
        sel.val(current);
        if (sel.val() !== current) { sel.val(''); return ''; }
        return current;
    }

    function uniq(list, f) {
        var o = {};
        list.forEach(function (r) { var k = f(r); if (k) { o[k] = true; } });
        return Object.keys(o).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    }

    function renderFilters() {
        var all = prodRows('A', 'all').concat(prodRows('B', 'all'));
        renderCatTree();
        renderSeries();
        S.marca = fillSelect('#jest-marca', uniq(all.filter(catOk), function (r) { return r.marca; }), S.marca, 'Todas');
        S.prod = fillSelect('#jest-prod', uniq(all.filter(function (r) {
            return catOk(r) && (!S.marca || r.marca === S.marca);
        }), function (r) { return r.prod; }), S.prod, 'Todos');
        $('#jest-filtro-nota').text(hasProdFilter()
            ? 'Categoría, marca y producto solo filtran las ventas de productos. Otros ingresos, descuentos en línea aparte y clientes siguen sin ese filtro.'
            : '');
    }



    /* ---------------- selección de series ---------------- */

    function allSeries() {
        return $('#jest-ser-list input.jest-sk').map(function () { return this.value; }).get();
    }

    function renderSeries() {
        var all = allSeries();
        $('#jest-ser-list input.jest-sk').each(function () {
            this.checked = !S.series || S.series[this.value] === true;
        });
        var sel = S.series ? Object.keys(S.series) : all;
        var lbl;
        if (!S.series || sel.length === all.length) {
            lbl = 'Todas';
        } else if (sel.length === 0) {
            lbl = 'Ninguna';
        } else if (sel.length <= 3) {
            lbl = sel.join(', ');
        } else {
            lbl = sel.length + ' de ' + all.length;
        }
        $('#jest-ser-lbl').text(lbl);
    }

    function setSeries(list) {
        var all = allSeries();
        if (list.length === all.length) {
            S.series = null;
        } else {
            S.series = {};
            list.forEach(function (c) { S.series[c] = true; });
        }
        render();
    }

    function seriesEvents() {
        var box = $('#jest-ser-box');
        $('#jest-ser-btn').on('click', function (e) {
            e.stopPropagation();
            box.toggle();
        });
        $(document).on('mousedown', function (e) {
            if (box.is(':visible') && !$(e.target).closest('#jest-ser-box, #jest-ser-btn').length) { box.hide(); }
        });
        box.on('change', 'input.jest-sk', function () {
            setSeries($('#jest-ser-list input.jest-sk:checked').map(function () { return this.value; }).get());
        });
        box.on('click', 'button[data-sact]', function () {
            setSeries($(this).data('sact') === 'all' ? allSeries() : []);
        });
        renderSeries();
    }

    /* ---------------- árbol de categorías ---------------- */

    /* Si lo elegido es una sola categoría con sus hijas, devuelve esa categoría */
    function singleCat() {
        if (!S.cats) { return ''; }
        var k = Object.keys(S.cats);
        if (k.length === 1) { return k[0]; }
        var t = TREE.t;
        if (!t) { return ''; }
        var tops = k.filter(function (id) { return t.nodes[id] && !S.cats[t.nodes[id].parent]; });
        if (tops.length !== 1) { return ''; }
        var d = descendants(t, tops[0], []);
        return d.length === k.length && d.every(function (id) { return S.cats[id] === true; }) ? tops[0] : '';
    }

    function selectOneCat(id) {
        if (singleCat() === id) {
            S.cats = null;
        } else {
            S.cats = {};
            // la categoría con todas sus hijas, igual que al marcarla en el árbol
            (TREE.t && TREE.t.nodes[id] ? descendants(TREE.t, id, []) : [id]).forEach(function (c) { S.cats[c] = true; });
            // muestra la rama abierta hasta esa categoría
            var c = CAT && CAT.cats[id];
            while (c && CAT.cats[c.parent]) { TREE.open[c.parent] = true; c = CAT.cats[c.parent]; }
        }
        S.prod = '';
        render();
    }

    /* Construye el árbol con las categorías que tienen ventas en A o B y sus padres */
    function buildTree() {
        var nodes = {}, extra = [];
        var rows = prodRows('A', 'all').concat(prodRows('B', 'all'));
        var valB = {};
        prodRows('B', 'cat').forEach(function (r) { valB[r.catId] = (valB[r.catId] || 0) + val(r); });

        rows.forEach(function (r) {
            var id = r.catId;
            if (!id || nodes[id]) { return; }
            var c = CAT.cats[id];
            if (!c) {
                nodes[id] = {id: id, name: r.cat, parent: '', active: true, depth: 99, kids: [], extra: true};
                extra.push(id);
                return;
            }
            // la categoría y todos sus padres, sin la raíz ni la de inicio
            while (c && !nodes[c.id] && c.depth > 1) {
                nodes[c.id] = {id: c.id, name: c.name, parent: c.parent, active: c.active, depth: c.depth, kids: []};
                c = CAT.cats[c.parent];
            }
        });
        // nodos con ventas que son raíz o inicio en PrestaShop
        rows.forEach(function (r) {
            var c = CAT.cats[r.catId];
            if (c && !nodes[c.id]) {
                nodes[c.id] = {id: c.id, name: c.name, parent: '', active: c.active, depth: c.depth, kids: []};
            }
        });

        var roots = [];
        Object.keys(nodes).forEach(function (id) {
            var n = nodes[id];
            if (n.extra) { return; }
            if (n.parent && nodes[n.parent]) { nodes[n.parent].kids.push(id); } else { roots.push(id); }
        });
        var byName = function (a, b) { return nodes[a].name.localeCompare(nodes[b].name, 'es'); };
        Object.keys(nodes).forEach(function (id) { nodes[id].kids.sort(byName); });
        roots.sort(byName);
        extra.sort(byName);

        // valor propio + hijas
        var total = function (id) {
            var n = nodes[id];
            if (n.tot !== undefined) { return n.tot; }
            n.tot = valB[id] || 0;
            n.kids.forEach(function (k) { n.tot += total(k); });
            return n.tot;
        };
        Object.keys(nodes).forEach(total);

        return {nodes: nodes, roots: roots.concat(extra)};
    }

    function descendants(t, id, out) {
        out.push(id);
        t.nodes[id].kids.forEach(function (k) { descendants(t, k, out); });
        return out;
    }

    function matches(t, id, q) {
        if (!q) { return true; }
        if (t.nodes[id].name.toLowerCase().indexOf(q) >= 0) { return true; }
        return t.nodes[id].kids.some(function (k) { return matches(t, k, q); });
    }

    function renderCatTree() {
        var box = $('#jest-cat-tree');
        if (!box.length || !CAT) { return; }
        var t = buildTree();
        TREE.t = t;
        var all = Object.keys(t.nodes);

        // limpia de la selección las categorías que ya no aparecen
        if (S.cats) {
            Object.keys(S.cats).forEach(function (id) { if (!t.nodes[id]) { delete S.cats[id]; } });
        }
        var isOn = function (id) { return !S.cats || S.cats[id] === true; };
        var q = TREE.q.toLowerCase();

        var html = function (ids, lvl) {
            var out = '<ul class="' + (lvl ? '' : 'jest-root') + '">';
            ids.forEach(function (id) {
                if (!matches(t, id, q)) { return; }
                var n = t.nodes[id], kids = n.kids.length > 0;
                var open = q !== '' || TREE.open[id] === true;
                out += '<li data-id="' + esc(id) + '">'
                    + (kids ? '<span class="jest-tg" data-id="' + esc(id) + '">' + (open ? '&#9662;' : '&#9656;') + '</span>' : '<span class="jest-tg"></span>')
                    + '<label class="' + (n.active ? '' : 'jest-off') + (n.extra ? ' jest-extra' : '') + '">'
                    + '<input type="checkbox" class="jest-ck" value="' + esc(id) + '"' + (isOn(id) ? ' checked' : '') + '> '
                    + esc(n.name) + '</label>'
                    + (n.tot ? '<span class="jest-cnt">' + esc(fmtShort(n.tot)) + '</span>' : '');
                if (kids && open) { out += html(n.kids, lvl + 1); }
                out += '</li>';
            });
            return out + '</ul>';
        };
        var scroll = box.scrollTop();
        box.html(t.roots.length ? html(t.roots, 0) : '<p class="text-muted" style="margin:6px 0">No hay categorías con ventas en estos periodos.</p>');
        box.scrollTop(scroll);

        // casillas a medias en las categorías con hijas
        box.find('input.jest-ck').each(function () {
            var id = this.value, n = t.nodes[id];
            if (!n || !n.kids.length) { return; }
            var d = descendants(t, id, []), on = d.filter(isOn).length;
            this.indeterminate = on > 0 && on < d.length;
        });

        var lbl;
        if (!S.cats || Object.keys(S.cats).length === all.length) {
            lbl = 'Todas';
        } else if (Object.keys(S.cats).length === 0) {
            lbl = 'Ninguna';
        } else if (singleCat()) {
            lbl = t.nodes[singleCat()] ? t.nodes[singleCat()].name : '1 categoría';
        } else {
            lbl = Object.keys(S.cats).length + ' de ' + all.length;
        }
        $('#jest-cat-lbl').text(lbl);
    }

    function setCats(ids, on) {
        var t = TREE.t;
        if (!t) { return; }
        var sel = {};
        Object.keys(t.nodes).forEach(function (id) { if (!S.cats || S.cats[id] === true) { sel[id] = true; } });
        ids.forEach(function (id) { if (on) { sel[id] = true; } else { delete sel[id]; } });
        S.cats = Object.keys(sel).length === Object.keys(t.nodes).length ? null : sel;
        S.prod = '';
        render();
    }

    function catTreeEvents() {
        var box = $('#jest-cat-box');
        $('#jest-cat-btn').on('click', function (e) {
            e.stopPropagation();
            box.toggle();
            if (box.is(':visible')) { $('#jest-cat-q').trigger('focus'); }
        });
        $(document).on('mousedown', function (e) {
            if (box.is(':visible') && !$(e.target).closest('#jest-cat-box, #jest-cat-btn').length) { box.hide(); }
        });
        box.on('click', '.jest-tg[data-id]', function () {
            var id = $(this).data('id') + '';
            TREE.open[id] = !TREE.open[id];
            renderCatTree();
        });
        box.on('change', 'input.jest-ck', function () {
            setCats(descendants(TREE.t, this.value, []), this.checked);
        });
        box.on('click', 'button[data-act]', function () {
            var act = $(this).data('act');
            if (act === 'all') { S.cats = null; S.prod = ''; render(); }
            if (act === 'none') { S.cats = {}; S.prod = ''; render(); }
            if (act === 'open' && TREE.t) { Object.keys(TREE.t.nodes).forEach(function (id) { TREE.open[id] = true; }); renderCatTree(); }
            if (act === 'close') { TREE.open = {}; renderCatTree(); }
        });
        $('#jest-cat-q').on('input', function () { TREE.q = this.value; renderCatTree(); });
    }

    /* ---------------- cálculos ---------------- */

    function totals(per) {
        var m = money();
        var pr = prodRows(per).filter(function (r) { return r.kind === 'prod'; });
        var devp = prodRows(per).filter(function (r) { return r.kind === 'devp'; });
        var ventas = sum(pr, function (r) { return val(r, m); });
        var uds = sum(pr, function (r) { return r.cant; });
        var dtoIn = sum(pr, function (r) { return dtoLinea(r, m); });
        var otros = sum(otherRows(per, ['otros']), function (r) { return val(r, m); });
        var dtoLin = sum(otherRows(per, ['dto']), function (r) { return val(r, m); });
        var devol = sum(devp, function (r) { return val(r, m); }) + (hasProdFilter() ? 0 : sum(otherRows(per, ['devo']), function (r) { return val(r, m); }));
        var devUds = sum(devp, function (r) { return r.cant; });
        var cli = DATA[per].c.filter(passSerie);
        var nfac = sum(cli.filter(function (r) { return !r.rect; }), function (r) { return r.nfac; });
        var nrect = sum(cli.filter(function (r) { return r.rect; }), function (r) { return r.nfac; });
        var neto = ventas + otros + dtoLin + devol;
        // Con filtro de categoría, marca o producto los descuentos de pedido entero no se pueden
        // repartir: solo cuenta lo descontado dentro de las líneas de esos productos.
        var descuentos = hasProdFilter() ? -dtoIn : dtoLin - dtoIn;
        var bruto = ventas + dtoIn;
        return {
            ventas: ventas, uds: uds, otros: otros, dtoLin: dtoLin, dtoIn: dtoIn, descuentos: descuentos,
            pctDto: bruto > 0 ? -descuentos / bruto * 100 : 0,
            devol: devol, devUds: devUds, neto: neto, nfac: nfac, nrect: nrect,
            ticket: nfac ? neto / nfac : 0,
            ventasMed: S.medida === 'uds' ? uds : ventas
        };
    }

    function group(per, rows, key, m) {
        var o = {};
        rows.forEach(function (r) {
            var k = key(r);
            if (!o[k]) { o[k] = {k: k, a: 0, b: 0, ua: 0, ub: 0, any: r}; }
            if (per === 'A') { o[k].a += val(r, m); o[k].ua += r.cant; } else { o[k].b += val(r, m); o[k].ub += r.cant; }
        });
        return o;
    }
    function groupBoth(rowsA, rowsB, key, m) {
        var o = group('A', rowsA, key, m), ob = group('B', rowsB, key, m);
        Object.keys(ob).forEach(function (k) {
            if (!o[k]) { o[k] = ob[k]; o[k].a = 0; o[k].ua = 0; } else { o[k].b = ob[k].b; o[k].ub = ob[k].ub; }
        });
        return Object.keys(o).map(function (k) {
            var x = o[k];
            x.dif = x.b - x.a;
            x.pct = pctNum(x.a, x.b);
            return x;
        });
    }

    function months(p) {
        var out = [], d = new Date(p.d0.getFullYear(), p.d0.getMonth(), 1);
        while (d <= p.d1) {
            out.push(d.getFullYear() + '-' + pad(d.getMonth() + 1));
            d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        }
        return out;
    }
    function ymLabel(ym, withYear) {
        var m = +ym.substr(5, 2) - 1;
        return MES[m] + (withYear ? ' ' + ym.substr(2, 2) : '');
    }

    /* ---------------- render ---------------- */

    function render() {
        if (!DATA.A || !DATA.B) { return; }
        renderFilters();
        var tab = $('#jest-tabs li.active a').attr('href');
        renderComp();
        if (tab === '#jest-prods') { renderProds(); }
        if (tab === '#jest-clis') { renderClis(); }
        if (tab === '#jest-resumen') { renderResumen(); }
    }

    function kpi(title, a, b, f, opts) {
        opts = opts || {};
        var c = opts.neutral ? '' : (opts.inverse ? cls(Math.abs(b), Math.abs(a)) : cls(a, b));
        var var_ = opts.noVar ? '' : ' · <span class="' + c + '">' + pct(Math.abs(a), Math.abs(b)) + '</span>';
        return '<div class="col-sm-6 col-md-4 col-lg-3 jest-kpi"><div class="panel panel-default"><div class="panel-body">'
            + '<div class="t">' + esc(title) + '</div>'
            + '<div class="v">' + esc(f(b)) + '</div>'
            + '<div class="s">A: ' + esc(f(a)) + var_ + '</div>'
            + (opts.extra ? '<div class="s">' + opts.extra + '</div>' : '')
            + '</div></div></div>';
    }

    function renderComp() {
        var A = totals('A'), B = totals('B'), m = money();
        var fm = function (v) { return fmt(v, m); };
        var html = '';
        html += kpi('Ventas de productos (' + medidaTxt() + ')', A.ventasMed, B.ventasMed, function (v) { return fmt(v); });
        if (S.medida === 'uds') {
            html += kpi('Ventas de productos (base imponible)', totalsMoney('A'), totalsMoney('B'), function (v) { return fmt(v, 'base'); });
        } else {
            html += kpi('Unidades vendidas', A.uds, B.uds, function (v) { return fmt(v, 'uds'); });
        }
        html += kpi('Otros ingresos (portes, ecotasa…)', A.otros, B.otros, fm);
        html += kpi('Descuentos concedidos' + (hasProdFilter() ? ' (solo en línea)' : ''), A.descuentos, B.descuentos, fm, {
            inverse: true,
            extra: fDec.format(B.pctDto) + ' % sobre lo vendido (A: ' + fDec.format(A.pctDto) + ' %)'
        });
        html += kpi('Devoluciones (rectificativas)', A.devol, B.devol, fm, {
            inverse: true,
            extra: fInt.format(Math.abs(B.devUds)) + ' uds y ' + fInt.format(B.nrect) + ' rectificativas (A: ' + fInt.format(A.nrect) + ')'
        });
        html += kpi('Neto facturado' + (hasProdFilter() ? ' (con filtro)' : ''), A.neto, B.neto, fm);
        html += kpi('Facturas', A.nfac, B.nfac, function (v) { return fInt.format(v); }, {
            extra: 'Ticket medio: ' + fmt(B.ticket, m) + ' (A: ' + fmt(A.ticket, m) + ')'
        });
        $('#jest-kpis').html(html);

        var take = 'Ventas de productos en ' + medidaTxt() + ': ' + fmt(B.ventasMed) + ' en B frente a ' + fmt(A.ventasMed) + ' en A';
        take += A.ventasMed ? ' (' + pct(A.ventasMed, B.ventasMed) + ').' : '.';
        if (B.descuentos) {
            take += ' Descuentos: ' + fDec.format(B.pctDto) + ' % de lo vendido.';
        }
        $('#jest-take').text(take);

        // Evolución mensual
        var ma = months(PER.A), mb = months(PER.B), n = Math.max(ma.length, mb.length);
        var byA = {}, byB = {};
        prodRows('A').forEach(function (r) { byA[r.ym] = (byA[r.ym] || 0) + val(r); });
        prodRows('B').forEach(function (r) { byB[r.ym] = (byB[r.ym] || 0) + val(r); });
        var labels = [], da = [], db = [], tips = [];
        var multiYear = mb.length > 12 || (mb.length && mb[0].substr(0, 4) !== mb[mb.length - 1].substr(0, 4));
        for (var i = 0; i < n; i++) {
            labels.push(mb[i] ? ymLabel(mb[i], multiYear) : (ma[i] ? ymLabel(ma[i], true) : ''));
            da.push(ma[i] ? round2(byA[ma[i]] || 0) : null);
            db.push(mb[i] ? round2(byB[mb[i]] || 0) : null);
            tips.push([(ma[i] ? ymLabel(ma[i], true) : '—'), (mb[i] ? ymLabel(mb[i], true) : '—')]);
        }
        $('#jest-mes-t').text('Evolución mensual · ' + medidaTxt());
        drawBar('mes', 'jest-c-mes', 'bar', labels, da, db, function (idx, dsi) {
            return (dsi === 0 ? 'A ' + tips[idx][0] : 'B ' + tips[idx][1]);
        });

        // Categorías
        var cats = groupBoth(prodRows('A', 'cat'), prodRows('B', 'cat'), function (r) { return r.catId; })
            .sort(function (x, y) { return y.b - x.b || y.a - x.a; }).slice(0, 12);
        var catIds = cats.map(function (x) { return x.k; });
        drawBar('cat', 'jest-c-cat', 'horizontalBar', cats.map(function (x) { return x.any.cat; }),
            cats.map(function (x) { return round2(x.a); }), cats.map(function (x) { return round2(x.b); }), null,
            function (label, idx) { selectOneCat(catIds[idx]); });

        renderDesglose(A, B);
    }

    function totalsMoney(per) {
        return sum(prodRows(per).filter(function (r) { return r.kind === 'prod'; }), function (r) { return r.base; });
    }
    function round2(v) { return Math.round(v * 100) / 100; }

    function drawBar(key, canvasId, type, labels, da, db, titleFn, onClickLabel) {
        if (typeof Chart === 'undefined') { return; }
        if (charts[key]) { charts[key].destroy(); }
        var horizontal = type === 'horizontalBar';
        var valueAxis = [{ticks: {beginAtZero: true, callback: function (v) { return fmtShort(v); }}}];
        var catAxis = [{ticks: {autoSkip: !horizontal, callback: function (v) { v = String(v); return v.length > 22 ? v.substr(0, 21) + '…' : v; }}}];
        var ctx = document.getElementById(canvasId).getContext('2d');
        charts[key] = new Chart(ctx, {
            type: type,
            data: {
                labels: labels,
                datasets: [
                    {label: 'A · ' + perTxt(PER.A), data: da, backgroundColor: C_A},
                    {label: 'B · ' + perTxt(PER.B), data: db, backgroundColor: C_B}
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                legend: {position: 'bottom'},
                tooltips: {
                    mode: 'index',
                    intersect: false,
                    callbacks: {
                        title: function (items, data) { return items.length ? data.labels[items[0].index] : ''; },
                        label: function (item, data) {
                            var v = data.datasets[item.datasetIndex].data[item.index];
                            var name = titleFn ? titleFn(item.index, item.datasetIndex) : (item.datasetIndex === 0 ? 'A' : 'B');
                            return name + ': ' + (v === null ? 'sin datos' : fmt(v));
                        }
                    }
                },
                scales: horizontal ? {xAxes: valueAxis, yAxes: catAxis} : {xAxes: catAxis, yAxes: valueAxis},
                onClick: onClickLabel ? function (evt) {
                    var el = charts[key].getElementAtEvent(evt)[0];
                    if (el) { onClickLabel(labels[el._index], el._index); }
                } : undefined
            }
        });
    }

    function renderDesglose(A, B) {
        var m = money();
        var rows = [
            ['Ventas de productos', A.ventas, B.ventas],
            ['Otros ingresos (portes, ecotasa, ajustes)', A.otros, B.otros],
            ['Descuentos en líneas de descuento', A.dtoLin, B.dtoLin],
            ['Descuentos dentro de las líneas de producto', -A.dtoIn, -B.dtoIn],
            ['Devoluciones (rectificativas)', A.devol, B.devol],
            ['Neto facturado', A.neto, B.neto]
        ];
        var th = '<tr><th>Concepto (' + esc(medidaTxt(m)) + ')</th><th class="n">A</th><th class="n">B</th><th class="n">Dif.</th><th class="n">Var.</th></tr>';
        var tb = rows.map(function (r, i) {
            var bold = i === rows.length - 1 ? ' style="font-weight:600"' : '';
            return '<tr' + bold + '><td>' + esc(r[0]) + '</td><td class="n">' + fmt(r[1], m) + '</td><td class="n">' + fmt(r[2], m)
                + '</td><td class="n">' + difTxt(r[1], r[2], m) + '</td><td class="n">' + pct(Math.abs(r[1]), Math.abs(r[2])) + '</td></tr>';
        }).join('');
        $('#jest-t-desglose thead').html(th);
        $('#jest-t-desglose tbody').html(tb);
    }

    /* ---------------- tablas genéricas ---------------- */

    function sortRows(rows, sort) {
        return rows.slice().sort(function (x, y) {
            var a = x[sort.k], b = y[sort.k];
            if (typeof a === 'string' || typeof b === 'string') {
                return sort.d * String(a || '').localeCompare(String(b || ''), 'es');
            }
            a = a === null || a === undefined ? -1e15 : a;
            b = b === null || b === undefined ? -1e15 : b;
            return sort.d * (a - b);
        });
    }

    function drawTable(sel, cols, rows, sort, opts) {
        opts = opts || {};
        var q = (opts.q || '').toLowerCase();
        if (q) {
            rows = rows.filter(function (r) {
                return cols.some(function (c) { return !c.n && String(r[c.k] || '').toLowerCase().indexOf(q) >= 0; });
            });
        }
        rows = sortRows(rows, sort);
        var max = 0;
        rows.forEach(function (r) { max = Math.max(max, Math.abs(r.a || 0), Math.abs(r.b || 0)); });
        var th = '<tr>' + cols.map(function (c) {
            var arrow = sort.k === c.k ? (sort.d > 0 ? ' ▲' : ' ▼') : '';
            return '<th class="' + (c.n ? 'n' : '') + '" data-k="' + c.k + '">' + esc(c.t) + arrow + '</th>';
        }).join('') + (opts.bar ? '<th class="hidden-xs" style="width:15%"></th>' : '') + '</tr>';
        var tb = rows.map(function (r) {
            var selc = opts.selKey && opts.selVal && r[opts.selKey] === opts.selVal ? ' sel' : '';
            var tr = '<tr class="' + (opts.click ? 'click' : '') + selc + '" data-key="' + esc(r[opts.selKey || 'k']) + '">';
            cols.forEach(function (c) {
                var v = c.f ? c.f(r) : r[c.k];
                tr += '<td class="' + (c.n ? 'n ' : '') + (c.cls ? c.cls(r) : '') + '">' + esc(v) + '</td>';
            });
            if (opts.bar) {
                tr += '<td class="hidden-xs"><div class="jest-bar" style="width:' + (max ? Math.abs(r.b) / max * 100 : 0) + '%"></div>'
                    + '<div class="jest-bar a" style="width:' + (max ? Math.abs(r.a) / max * 100 : 0) + '%"></div></td>';
            }
            return tr + '</tr>';
        }).join('');
        var t = $(sel);
        t.find('thead').html(th);
        t.find('tbody').html(tb || '<tr><td colspan="' + (cols.length + 1) + '" class="text-muted">No hay datos con estos filtros.</td></tr>');
        t.find('th[data-k]').off('click').on('click', function () {
            var k = $(this).data('k');
            if (sort.k === k) { sort.d *= -1; } else { sort.k = k; sort.d = typeof rows[0] !== 'undefined' && typeof rows[0][k] === 'string' ? 1 : -1; }
            opts.redraw();
        });
        t.find('tbody tr.click').off('click').on('click', function () { opts.click(String($(this).attr('data-key'))); });
        return rows;
    }

    function stdCols(first, m) {
        var c = [first];
        return c.concat(colsAB(m));
    }
    function colsAB(m) {
        return [
            {k: 'a', t: 'A', n: true, f: function (r) { return fmt(r.a, m); }},
            {k: 'b', t: 'B', n: true, f: function (r) { return fmt(r.b, m); }},
            {k: 'dif', t: 'Dif.', n: true, f: function (r) { return difTxt(r.a, r.b, m); }, cls: function (r) { return cls(r.a, r.b); }},
            {k: 'pct', t: 'Var.', n: true, f: function (r) { return pct(r.a, r.b); }, cls: function (r) { return cls(r.a, r.b); }}
        ];
    }

    function csv(rows, cols, name) {
        var lines = [cols.map(function (c) { return c.t; }).join(';')];
        rows.forEach(function (r) {
            lines.push(cols.map(function (c) {
                var v = r[c.k];
                if (typeof v === 'number') { return String(Math.round(v * 10000) / 10000).replace('.', ','); }
                v = String(v === null || v === undefined ? '' : v);
                return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
            }).join(';'));
        });
        var blob = new Blob(['﻿' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
        var a = document.createElement('a');
        a.href = URL_.createObjectURL(blob);
        a.download = name + '_' + iso(PER.B.d0) + '_' + iso(PER.B.d1) + '.csv';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL_.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    var URL_ = window.URL || window.webkitURL;

    /* ---------------- Productos ---------------- */

    var PV_HELP = {
        cat: 'Categoría por defecto del producto en PrestaShop. Pulsa una fila para filtrar todo el panel.',
        prod: 'Producto de PrestaShop: suma todas sus combinaciones (colores, montaje, neumáticos…). Pulsa una fila para filtrar.',
        marca: 'Marca del producto en PrestaShop. Pulsa una fila para filtrar.',
        ref: 'Detalle por referencia de la línea de factura.',
        sin: 'Referencias vendidas que no están en el catálogo de PrestaShop. Actualiza el catálogo o revisa si son productos antiguos o portes con referencia.',
        otros: 'Líneas que no son productos: otros ingresos (en positivo), descuentos (en negativo) y lo que no es producto en las rectificativas. Siempre en importe.'
    };

    function renderProds() {
        var m = S.medida, v = S.pv, cols, rows, click = null, selKey = 'k', selVal = '';
        $('#jest-pp li').removeClass('active').filter(function () { return $(this).find('a').data('v') === v; }).addClass('active');
        $('#jest-pp-help').text(PV_HELP[v]);

        if (v === 'otros') {
            m = money();
            var kinds = ['otros', 'dto', 'devo'];
            var label = {otros: 'Otros ingresos', dto: 'Descuento', devo: 'Devolución'};
            rows = groupBoth(otherRows('A', kinds), otherRows('B', kinds), function (r) { return r.kind + '|' + r.ref + '|' + r.desc; }, m)
                .map(function (x) { x.tipo = label[x.any.kind]; x.ref = x.any.ref; x.desc = x.any.desc || '(sin descripción)'; return x; });
            cols = [{k: 'tipo', t: 'Tipo'}, {k: 'ref', t: 'Referencia'}, {k: 'desc', t: 'Descripción'}].concat(colsAB(m));
        } else {
            var skip = v === 'cat' ? 'cat' : (v === 'marca' ? 'marca' : (v === 'prod' ? 'prod' : null));
            var ra = prodRows('A', skip), rb = prodRows('B', skip);
            if (v === 'sin') {
                ra = ra.filter(function (r) { return !r.catalog; });
                rb = rb.filter(function (r) { return !r.catalog; });
            }
            var keyFn = {cat: function (r) { return r.catId; }, prod: function (r) { return r.prod; }, marca: function (r) { return r.marca; }}[v]
                || function (r) { return r.ref; };
            rows = groupBoth(ra, rb, keyFn, m);
            var totalB = sum(rows, function (x) { return x.b; });
            rows.forEach(function (x) {
                x.peso = totalB ? x.b / totalB * 100 : 0;
                x.cat = x.any.cat; x.label = x.any.cat; x.prod = x.any.prod; x.marca = x.any.marca;
                x.desc = DATA.B.descByRef[x.k] || DATA.A.descByRef[x.k] || x.any.desc;
                x.ua_ = x.ua; x.ub_ = x.ub;
            });
            var peso = {k: 'peso', t: 'Peso B', n: true, f: function (r) { return fDec.format(r.peso) + ' %'; }};
            if (v === 'cat') {
                cols = [{k: 'label', t: 'Categoría'}].concat(colsAB(m), [peso]);
                click = function (k) { selectOneCat(k); };
                selVal = singleCat();
            } else if (v === 'marca') {
                cols = [{k: 'k', t: 'Marca'}].concat(colsAB(m), [peso]);
                click = function (k) { S.marca = S.marca === k ? '' : k; S.prod = ''; render(); };
                selVal = S.marca;
            } else if (v === 'prod') {
                cols = [{k: 'k', t: 'Producto'}, {k: 'cat', t: 'Categoría'}].concat(colsAB(m), [peso]);
                click = function (k) { S.prod = S.prod === k ? '' : k; render(); };
                selVal = S.prod;
            } else {
                cols = [{k: 'k', t: 'Referencia'}, {k: 'desc', t: 'Descripción'}];
                if (v === 'ref') { cols.push({k: 'prod', t: 'Producto'}, {k: 'cat', t: 'Categoría'}); }
                cols = cols.concat(colsAB(m));
                if (m !== 'uds') {
                    cols.push({k: 'ub_', t: 'Uds B', n: true, f: function (r) { return fmt(r.ub_, 'uds'); }});
                }
            }
        }

        current.pcols = cols;
        current.prod = drawTable('#jest-t-prod', cols, rows, S.psort, {
            q: S.pq, bar: v !== 'otros', click: click, selKey: selKey, selVal: selVal, redraw: renderProds
        });
        $('#jest-pcount').text(fInt.format(current.prod.length) + ' filas · ' + medidaTxt(m));
    }

    /* ---------------- Clientes ---------------- */

    var CV_HELP = {
        top: 'Facturación por cliente en cada periodo (incluye rectificativas en negativo). No le afectan los filtros de categoría, marca y producto.',
        nuevos: 'Clientes que compran en B y no compraron en A.',
        perdidos: 'Clientes que compraron en A y no han comprado en B.',
        prov: 'Facturación por provincia de la factura.'
    };

    function renderClis() {
        var m = money(), v = S.cv;
        $('#jest-cp li').removeClass('active').filter(function () { return $(this).find('a').data('v') === v; }).addClass('active');
        $('#jest-cp-help').text(CV_HELP[v]);
        var ca = DATA.A.c.filter(passSerie), cb = DATA.B.c.filter(passSerie);
        var cval = function (r) { return m === 'total' ? r.total : r.base; };
        var cols, rows;
        var build = function (rowsA, rowsB, key) {
            var o = {};
            var add = function (r, per) {
                var k = key(r);
                if (!o[k]) { o[k] = {k: k, nombre: r.nombre, prov: r.prov, a: 0, b: 0, fa: 0, fb: 0}; }
                if (per === 'A') { o[k].a += cval(r); if (!r.rect) { o[k].fa += r.nfac; } }
                else { o[k].b += cval(r); if (!r.rect) { o[k].fb += r.nfac; } o[k].nombre = r.nombre; o[k].prov = r.prov; }
            };
            rowsA.forEach(function (r) { add(r, 'A'); });
            rowsB.forEach(function (r) { add(r, 'B'); });
            return Object.keys(o).map(function (k) { var x = o[k]; x.dif = x.b - x.a; x.pct = pctNum(x.a, x.b); return x; });
        };
        var facCols = [
            {k: 'fa', t: 'Fact. A', n: true, f: function (r) { return fInt.format(r.fa); }},
            {k: 'fb', t: 'Fact. B', n: true, f: function (r) { return fInt.format(r.fb); }}
        ];
        if (v === 'prov') {
            rows = build(ca, cb, function (r) { return r.prov; });
            cols = [{k: 'k', t: 'Provincia'}].concat(colsAB(m), facCols);
        } else {
            rows = build(ca, cb, function (r) { return r.cod || r.nombre; });
            if (v === 'nuevos') { rows = rows.filter(function (x) { return x.fa === 0 && x.fb > 0; }); }
            if (v === 'perdidos') { rows = rows.filter(function (x) { return x.fa > 0 && x.fb === 0; }); }
            cols = [{k: 'k', t: 'Código'}, {k: 'nombre', t: 'Cliente'}, {k: 'prov', t: 'Provincia'}].concat(colsAB(m), facCols);
        }
        current.ccols = cols;
        current.cli = drawTable('#jest-t-cli', cols, rows, S.csort, {q: S.cq, bar: true, redraw: renderClis});
        $('#jest-ccount').text(fInt.format(current.cli.length) + ' filas · ' + medidaTxt(m));
    }

    /* ---------------- Resumen ---------------- */

    function li(label, text) { return '<li><b>' + esc(label) + ':</b> ' + text + '</li>'; }

    function renderResumen() {
        var A = totals('A'), B = totals('B'), m = S.medida, mm = money();
        var h = '';
        var ra = prodRows('A'), rb = prodRows('B');

        h += '<div class="row"><div class="col-md-5"><div class="panel panel-default"><div class="panel-body">'
            + '<div class="text-muted">Ventas de productos en ' + esc(medidaTxt()) + ' · B (' + esc(perTxt(PER.B)) + ')</div>'
            + '<div class="jest-big">' + esc(fmt(B.ventasMed)) + '</div>'
            + '<h3 class="' + cls(A.ventasMed, B.ventasMed) + '" style="margin-top:8px">' + esc(pct(A.ventasMed, B.ventasMed)) + ' <small>frente a ' + esc(fmt(A.ventasMed)) + ' en A (' + esc(perTxt(PER.A)) + ')</small></h3>'
            + '</div></div></div>';

        // Meses
        var ma = months(PER.A), mb = months(PER.B), byA = {}, byB = {};
        ra.forEach(function (r) { byA[r.ym] = (byA[r.ym] || 0) + val(r); });
        rb.forEach(function (r) { byB[r.ym] = (byB[r.ym] || 0) + val(r); });
        var up = 0, n = Math.min(ma.length, mb.length), best = null, downs = [];
        for (var i = 0; i < n; i++) {
            var a = byA[ma[i]] || 0, b = byB[mb[i]] || 0;
            if (b > a) { up++; } else if (b < a) { downs.push(ymLabel(mb[i], true) + ' (' + fmtShort(a) + ' → ' + fmtShort(b) + ')'); }
            if (best === null || b > (byB[mb[best]] || 0)) { best = i; }
        }
        var items = '';
        if (n > 1) {
            items += li('Meses', up + ' de ' + n + ' por encima del mismo mes de A.' + (downs.length ? ' Bajan: ' + esc(downs.join(', ')) + '.' : ''));
            if (best !== null) { items += li('Mejor mes de B', esc(MES_L[+mb[best].substr(5, 2) - 1] + ' ' + mb[best].substr(0, 4)) + ' con ' + esc(fmt(byB[mb[best]] || 0)) + '.'); }
        }
        items += li('Descuentos', esc(fmt(B.descuentos, mm)) + ', el ' + fDec.format(B.pctDto) + ' % de lo vendido (en A: ' + fDec.format(A.pctDto) + ' %).');
        items += li('Devoluciones', esc(fmt(B.devol, mm)) + ' en ' + fInt.format(B.nrect) + ' rectificativas (en A: ' + esc(fmt(A.devol, mm)) + ').');
        items += li('Otros ingresos', esc(fmt(B.otros, mm)) + ' (en A: ' + esc(fmt(A.otros, mm)) + ').');
        items += li('Ticket medio', esc(fmt(B.ticket, mm)) + ' en ' + fInt.format(B.nfac) + ' facturas (en A: ' + esc(fmt(A.ticket, mm)) + ').');
        h += '<div class="col-md-7"><div class="panel panel-default"><div class="panel-body"><ul class="jest-items list-unstyled">' + items + '</ul></div></div></div></div>';

        // Categorías y productos
        var cats = groupBoth(ra, rb, function (r) { return r.cat; }).sort(function (x, y) { return y.b - x.b; });
        var prods = groupBoth(ra, rb, function (r) { return r.prod; });
        var ups = prods.filter(function (x) { return x.dif > 0; }).sort(function (x, y) { return y.dif - x.dif; }).slice(0, 8);
        var downsP = prods.filter(function (x) { return x.dif < 0; }).sort(function (x, y) { return x.dif - y.dif; }).slice(0, 8);
        var nuevos = prods.filter(function (x) { return x.a <= 0 && x.b > 0; }).sort(function (x, y) { return y.b - x.b; });
        var tbl = function (rows, empty, first) {
            if (!rows.length) { return '<p class="text-muted">' + empty + '</p>'; }
            return '<table class="table table-condensed"><thead><tr><th>' + first + '</th><th class="text-right">A</th><th class="text-right">B</th><th class="text-right">Dif.</th></tr></thead><tbody>'
                + rows.map(function (x) {
                    return '<tr><td>' + esc(x.k) + '</td><td class="text-right">' + esc(fmt(x.a)) + '</td><td class="text-right">' + esc(fmt(x.b))
                        + '</td><td class="text-right ' + cls(x.a, x.b) + '">' + esc(difTxt(x.a, x.b)) + '</td></tr>';
                }).join('') + '</tbody></table>';
        };
        var growth = B.ventasMed - A.ventasMed, upSum = sum(ups, function (x) { return x.dif; });
        h += '<div class="row"><div class="col-md-6"><div class="panel panel-default"><div class="panel-heading"><b>Por categoría</b></div><div class="panel-body jest-scroll">'
            + tbl(cats, 'Sin datos.', 'Categoría') + '</div></div></div>';
        h += '<div class="col-md-6"><div class="panel panel-default"><div class="panel-heading"><b>Productos que más suben</b></div><div class="panel-body">'
            + (growth > 0 && ups.length ? '<p class="text-muted">Estos ' + ups.length + ' suman ' + esc(fmt(upSum)) + ' de los ' + esc(fmt(growth)) + ' de diferencia.</p>' : '')
            + tbl(ups, 'Ningún producto sube.', 'Producto') + '</div></div></div></div>';
        h += '<div class="row"><div class="col-md-6"><div class="panel panel-default"><div class="panel-heading"><b>Productos que bajan</b> <small class="text-muted">· sumando todas sus combinaciones</small></div><div class="panel-body">'
            + tbl(downsP, 'Ningún producto baja.', 'Producto') + '</div></div></div>';
        h += '<div class="col-md-6"><div class="panel panel-default"><div class="panel-heading"><b>Productos nuevos en B</b></div><div class="panel-body">'
            + tbl(nuevos.slice(0, 10), 'No hay productos nuevos.', 'Producto') + '</div></div></div></div>';

        // Cambios de referencia dentro del mismo producto
        var changes = [];
        prods.forEach(function (p) {
            if (p.b < p.a * 0.6) { return; }
            var refs = groupBoth(ra.filter(function (r) { return r.prod === p.k && r.catalog; }), rb.filter(function (r) { return r.prod === p.k && r.catalog; }), function (r) { return r.ref; }, 'uds');
            var lost = refs.filter(function (r) { return r.a >= 3 && r.b <= r.a * 0.5; });
            var gained = refs.filter(function (r) { return r.a <= 0 && r.b >= 2; });
            if (lost.length && gained.length) { changes.push({p: p, lost: lost, gained: gained}); }
        });
        if (changes.length) {
            h += '<div class="panel panel-default"><div class="panel-heading"><b>Referencias que cambian dentro del mismo producto</b> <small class="text-muted">· en unidades; la referencia vieja baja y la nueva sube</small></div><div class="panel-body jest-scroll">'
                + '<table class="table table-condensed"><thead><tr><th>Producto</th><th>Bajan</th><th>Suben</th></tr></thead><tbody>'
                + changes.map(function (c) {
                    return '<tr><td>' + esc(c.p.k) + '</td><td>' + esc(c.lost.map(function (r) { return r.k + ' (' + r.a + '→' + r.b + ')'; }).join(', '))
                        + '</td><td>' + esc(c.gained.map(function (r) { return r.k + ' (' + r.b + ')'; }).join(', ')) + '</td></tr>';
                }).join('') + '</tbody></table></div></div>';
        }

        // Clientes
        var cliMap = function (rows) {
            var o = {};
            rows.filter(passSerie).forEach(function (r) { if (!r.rect) { var k = r.cod || r.nombre; o[k] = (o[k] || 0) + r.nfac; } });
            return o;
        };
        var cA = cliMap(DATA.A.c), cB = cliMap(DATA.B.c);
        var nNuevos = Object.keys(cB).filter(function (k) { return !cA[k]; }).length;
        var nPerd = Object.keys(cA).filter(function (k) { return !cB[k]; }).length;
        var sinCat = groupBoth(ra.filter(function (r) { return !r.catalog; }), rb.filter(function (r) { return !r.catalog; }), function (r) { return r.ref; }).length;

        var acts = [];
        if (ups.length) { acts.push(['Reforzar lo que más crece', esc(ups.slice(0, 3).map(function (x) { return x.k + ' (' + difTxt(x.a, x.b) + ')'; }).join(', ')) + '.']); }
        if (downsP.length) { acts.push(['Revisar lo que baja', esc(downsP.slice(0, 3).map(function (x) { return x.k + ' (' + difTxt(x.a, x.b) + ')'; }).join(', ')) + '.']); }
        if (B.pctDto > A.pctDto + 0.5) { acts.push(['Vigilar los descuentos', 'Pasan del ' + fDec.format(A.pctDto) + ' % al ' + fDec.format(B.pctDto) + ' % de lo vendido.']); }
        if (Math.abs(B.devol) > Math.abs(A.devol) * 1.2 && B.devol) { acts.push(['Mirar las devoluciones', 'Suben de ' + esc(fmt(A.devol, mm)) + ' a ' + esc(fmt(B.devol, mm)) + '.']); }
        acts.push(['Clientes', fInt.format(Object.keys(cB).length) + ' con compras en B: ' + fInt.format(nNuevos) + ' nuevos y ' + fInt.format(nPerd) + ' de A que no han vuelto a comprar.']);
        if (sinCat) { acts.push(['Completar el catálogo', fInt.format(sinCat) + ' referencias vendidas sin catalogar. Están en Productos > Sin catalogar.']); }
        h += '<div class="panel panel-default"><div class="panel-heading"><b>Para tener en cuenta</b></div><div class="panel-body"><ol>'
            + acts.map(function (a) { return '<li><b>' + esc(a[0]) + '.</b> ' + a[1] + '</li>'; }).join('') + '</ol>'
            + (hasProdFilter() ? '<p class="jest-note">Hay filtros de categoría, marca o producto activos: el resumen de productos los respeta.</p>' : '')
            + '</div></div>';

        $('#jest-resumen').html(h);
    }

    /* ---------------- catálogo (solo admin) ---------------- */

    function catalogButtons() {
        $('#jest-probar').on('click', function () {
            var b = $(this).prop('disabled', true);
            $('#jest-sync-res').html('<span class="text-muted"><i class="fa fa-circle-o-notch fa-spin"></i> Probando…</span>');
            getJSON({ajax: 'probar'}).then(function (r) {
                $('#jest-sync-res').html('<div class="alert alert-success">' + esc(r.msg) + '</div>');
            }, function (xhr, s, e) {
                $('#jest-sync-res').html('<div class="alert alert-danger">' + esc(ajaxError(xhr, s, e)) + '</div>');
            }).always(function () { b.prop('disabled', false); });
        });
        $('#jest-sync').on('click', function () {
            var b = $(this).prop('disabled', true);
            $('#jest-sync-res').html('<div class="alert alert-info"><i class="fa fa-circle-o-notch fa-spin"></i> Descargando categorías, marcas, productos y combinaciones de PrestaShop. Puede tardar un par de minutos con catálogos grandes; no cierres la página.</div>');
            getJSON({ajax: 'sync'}).then(function (r) {
                var x = r.res;
                $('#jest-sync-res').html('<div class="alert alert-success"><b>Catálogo actualizado.</b><ul>'
                    + '<li>' + fInt.format(x.referencias) + ' referencias: ' + fInt.format(x.nuevas) + ' nuevas y ' + fInt.format(x.actualizadas) + ' actualizadas.</li>'
                    + '<li>Leídos ' + fInt.format(x.productos) + ' productos, ' + fInt.format(x.combinaciones) + ' combinaciones y ' + fInt.format(x.categorias || 0) + ' categorías en ' + fDec.format(x.segundos) + ' s.</li>'
                    + (x.duplicadas ? '<li>' + fInt.format(x.duplicadas) + ' referencias repetidas en PrestaShop: se ha quedado la primera (combinación antes que producto).</li>' : '')
                    + '<li>Total en el catálogo: ' + fInt.format(x.total_catalogo) + '. Vendidas sin catalogar: ' + fInt.format(x.sin_catalogar) + '.</li></ul></div>');
                CAT = null;
                load();
            }, function (xhr, s, e) {
                $('#jest-sync-res').html('<div class="alert alert-danger"><b>No se ha podido actualizar.</b> ' + esc(ajaxError(xhr, s, e)) + '</div>');
            }).always(function () { b.prop('disabled', false); });
        });
    }

    /* ---------------- eventos ---------------- */

    $(function () {
        setDates(atajo('ytd'));

        $('#jest-atajo').on('change', function () {
            if (this.value === 'mm' || this.value === 'qq') {
                PICK.mode = this.value;
                fillPick(this.value);
                $('#jest-pick').show();
                applyPick();
                return;
            }
            PICK.mode = '';
            $('#jest-pick').hide();
            if (this.value !== 'custom') { setDates(atajo(this.value)); load(); }
        });
        $('#jest-pa, #jest-pay, #jest-pb, #jest-pby').on('change', applyPick);
        $('#jest-a0, #jest-a1, #jest-b0, #jest-b1').on('change input', function () {
            if (!settingDates) { PICK.mode = ''; $('#jest-pick').hide(); }
        });
        $('#jest-a0, #jest-a1, #jest-b0, #jest-b1').on('change changeDate', function () {
            if (!settingDates) { $('#jest-atajo').val('custom'); }
        });
        $('#jest-aplicar').on('click', load);

        $('#jest-medida button').on('click', function () {
            $('#jest-medida button').removeClass('active');
            $(this).addClass('active');
            S.medida = $(this).data('m');
            render();
        });
        seriesEvents();
        catTreeEvents();
        $('#jest-marca').on('change', function () { S.marca = this.value; S.prod = ''; render(); });
        $('#jest-prod').on('change', function () { S.prod = this.value; render(); });
        $('#jest-reset').on('click', function () {
            S.series = null; S.cats = null; S.marca = ''; S.prod = '';
            render();
        });

        $('#jest-tabs a[data-toggle="tab"]').on('shown.bs.tab', function () { render(); });
        $('#jest-pp a').on('click', function (e) { e.preventDefault(); S.pv = $(this).data('v'); S.psort = {k: S.pv === 'otros' ? 'b' : 'b', d: -1}; renderProds(); });
        $('#jest-cp a').on('click', function (e) { e.preventDefault(); S.cv = $(this).data('v'); renderClis(); });
        $('#jest-pq').on('input', function () { S.pq = this.value; renderProds(); });
        $('#jest-cq').on('input', function () { S.cq = this.value; renderClis(); });
        $('#jest-pcsv').on('click', function () { if (current.prod.length) { csv(current.prod, current.pcols, 'productos_' + S.pv); } });
        $('#jest-ccsv').on('click', function () { if (current.cli.length) { csv(current.cli, current.ccols, 'clientes_' + S.cv); } });

        if (ADMIN) { catalogButtons(); }
        if (location.hash === '#catalogo') { $('#jest-tabs a[href="#jest-catalogo"]').tab('show'); }
        load();
    });
}(jQuery));
