// Commission tracker: catering and party commission for Jace, Hannah and
// anyone Justin adds. Reached with Google sign-in alone (no manager PIN), so
// earners who are not managers can use it.
//
// Who sees what is decided in the database (schema.sql, commission_* tables):
// an earner reads and logs only their own orders; the owner (role 'admin' in
// commission_people) sees everyone, marks orders paid and edits rates. The
// database also sets each order's rate and delivery pay itself, so the numbers
// this page sends for those are only a preview.

import { el, clear, fmt, todayISO, parts, mondayOf, shiftDate } from '../util.js';
import { sbClient } from '../store.js';

// Pay weeks run Monday through Sunday, matching weekly payroll.
const state = { view: null, wk: null, filter: 'all', editing: null, type: null };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekLabel = (wk) => {
  const a = parts(wk); const b = parts(shiftDate(wk, 6));
  return a.m === b.m ? `${MON[a.m - 1]} ${a.d}–${b.d}` : `${MON[a.m - 1]} ${a.d} – ${MON[b.m - 1]} ${b.d}`;
};

const earn = (e) => {
  const c = (+e.net || 0) * (+e.rate || 0);
  const d = e.delivered ? (+e.delivery_pay || 0) : 0;
  const t = +e.tip || 0;
  return { c, d, t, all: c + d + t };
};
const sums = (list) => list.reduce((s, e) => {
  const x = earn(e);
  s.c += x.c; s.d += x.d; s.t += x.t; s.all += x.all;
  if (!e.paid) s.unpaid += x.all;
  return s;
}, { c: 0, d: 0, t: 0, all: 0, unpaid: 0 });
const pct = (r) => `${Math.round((+r || 0) * 1000) / 10}%`;
const num = (v) => { const x = parseFloat(v); return Number.isFinite(x) && x > 0 ? x : 0; };
const shortDay = (iso) => { const { m, d } = parts(iso); return `${m}/${d}`; };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `type-${Date.now()}`;

export async function renderCommissions(ctx, param) {
  const root = clear(ctx.root);
  root.append(el('div.spinner'));
  const rest = sbClient();
  if (!rest) {
    clear(root).append(el('div.banner.banner-bad', {}, el('span', 'The commission tracker needs the shared database connection.')));
    return;
  }
  if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) state.wk = mondayOf(param);
  if (!state.wk) state.wk = mondayOf(todayISO());

  const email = String(rest.email || '').toLowerCase();
  const [people, rates] = await Promise.all([
    rest.select('commission_people', 'select=*&active=eq.true&order=sort_order'),
    rest.select('commission_rates', 'select=*&order=sort_order'),
  ]);
  const me = people.find((p) => p.email === email);
  if (!me) {
    clear(root).append(el('div.gate', {}, el('div.card', {}, el('div.card-body', {},
      el('h1', 'No commission tracker'),
      el('p', `${email || 'This account'} doesn't have a commission tracker yet. Ask Justin to add you.`)))));
    return;
  }
  const isAdmin = me.role === 'admin';
  const earners = people.filter((p) => p.role === 'earner');
  if (!state.view || (!isAdmin && state.view !== me.id) || (state.view !== 'all' && !people.some((p) => p.id === state.view))) {
    state.view = isAdmin ? 'all' : me.id;
  }

  const start = state.wk; const end = shiftDate(state.wk, 6);
  const entries = await rest.select('commission_entries',
    `select=*&order_date=gte.${start}&order_date=lte.${end}&order=order_date.desc,created_at.desc`);

  const rerender = () => renderCommissions(ctx);
  const person = (id) => people.find((p) => p.id === id);
  const ratesFor = (id) => rates.filter((r) => r.person_id === id);
  const typeLabel = (e) => (rates.find((r) => r.person_id === e.person_id && r.type === e.type) || { label: e.type }).label;

  // ------------------------------------------------------------- header
  const mon = (n) => el('button.btn.btn-sm', { type: 'button', 'aria-label': n < 0 ? 'Previous week' : 'Next week',
    onclick: () => { state.wk = shiftDate(state.wk, 7 * n); state.editing = null; rerender(); } }, n < 0 ? '‹' : '›');
  const thisWeek = mondayOf(todayISO());
  const switcher = isAdmin ? el('div.btn-row.cm-people', {},
    [{ id: 'all', name: 'Everyone' }, ...earners].map((p) => el(`button.btn.btn-sm${state.view === p.id ? '.btn-primary' : ''}`, {
      type: 'button', 'aria-pressed': String(state.view === p.id),
      onclick: () => { state.view = p.id; state.editing = null; state.type = null; rerender(); },
    }, p.name))) : null;

  const list = state.view === 'all' ? entries : entries.filter((e) => e.person_id === state.view);
  const s = sums(list);
  const tile = (k, v, n, cls) => el(`div.tile${cls ? `.${cls}` : ''}`, {}, el('div.k', k), el('div.v', v), n ? el('div.n', n) : null);
  const who = state.view === 'all' ? 'Everyone' : person(state.view)?.name;

  clear(root).append(
    el('div.cal-head', {}, el('h1', state.view === 'all' ? 'Commissions' : `${who}'s commission`)),
    el('div.cm-monthbar', {}, mon(-1), el('strong.cm-month', `Week of ${weekLabel(state.wk)}`), mon(1),
      state.wk !== thisWeek ? el('button.btn.btn-sm', { type: 'button', onclick: () => { state.wk = thisWeek; rerender(); } }, 'This week') : null),
    ...(switcher ? [switcher] : []),
    el('div.card', {}, el('div.card-body.tight', {}, el('div.tiles.cm-tiles', {},
      tile(state.wk === thisWeek ? 'Earned this week' : 'Earned that week', fmt(s.all),
        list.length ? `${fmt(s.unpaid)} not yet paid · ${list.length} order${list.length === 1 ? '' : 's'}` : 'no orders yet', 'big'),
      tile('Commission', fmt(s.c)),
      tile('Delivery pay', fmt(s.d)),
      tile('Tips', fmt(s.t))))),
  );

  if (state.view === 'all') return renderOverview();
  return renderTracker();

  // ------------------------------------------------------------ overview
  function renderOverview() {
    const body = el('tbody');
    for (const p of earners) {
      const ps = sums(entries.filter((e) => e.person_id === p.id));
      body.append(el('tr', { style: 'cursor:pointer', onclick: () => { state.view = p.id; rerender(); } },
        el('td', el('strong', p.name)), el('td.num', fmt(ps.c)), el('td.num', fmt(ps.d)), el('td.num', fmt(ps.t)),
        el('td.num', el('strong', fmt(ps.all))), el('td.num', fmt(ps.unpaid))));
    }
    if (!earners.length) body.append(el('tr', {}, el('td', { colSpan: 6 }, el('p.hint', 'No one added yet.'))));

    root.append(
      el('div.card', {},
        el('div.card-head', {}, el('h2', `Everyone, week of ${weekLabel(state.wk)}`)),
        el('div.card-body.tight', {}, el('div.table-scroll', {}, el('table.tip-table', { style: 'min-width:520px' },
          el('thead', {}, el('tr', {}, el('th', 'Person'), el('th', 'Commission'), el('th', 'Delivery'), el('th', 'Tips'), el('th', 'Total'), el('th', 'Unpaid'))),
          body))),
        el('div.card-body', {}, el('p.hint', 'Weeks run Monday through Sunday. Tap a person to open their week and mark it paid on payroll. Duties fees and salaries are paid separately and aren\'t included.'))),
      el('div.card', {},
        el('div.card-head', {}, el('h2', 'People and rates')),
        el('div.card-body', {}, ...earners.map(manageCard), addPersonForm())));
  }

  function manageCard(p) {
    const inputs = ratesFor(p.id).map((r) => {
      const i = el('input', { type: 'number', inputMode: 'decimal', step: '0.5', min: '0', max: '100', value: String(Math.round(r.rate * 1000) / 10) });
      return { r, i, row: el('div.field.cm-rate', {}, el('label', `${r.label} (%)`), i) };
    });
    const dp = el('input', { type: 'number', inputMode: 'decimal', min: '0', value: String(+p.delivery_pay) });
    const nl = el('input', { type: 'text', placeholder: 'e.g. New account' });
    const nr = el('input', { type: 'number', inputMode: 'decimal', step: '0.5', min: '0', placeholder: '%' });
    const msg = el('p.ok-msg');
    const save = el('button.btn.btn-primary', { type: 'button' }, `Save ${p.name}'s rates`);
    save.addEventListener('click', async () => {
      save.disabled = true; msg.className = 'ok-msg'; msg.textContent = '';
      try {
        for (const { r, i } of inputs) {
          const v = Math.min(100, Math.max(0, parseFloat(i.value) || 0)) / 100;
          if (+r.rate !== v) await rest.update('commission_rates', `person_id=eq.${p.id}&type=eq.${encodeURIComponent(r.type)}`, { rate: v });
        }
        const dv = Math.max(0, parseFloat(dp.value) || 0);
        if (+p.delivery_pay !== dv) await rest.update('commission_people', `id=eq.${p.id}`, { delivery_pay: dv });
        if (nl.value.trim() && Number.isFinite(parseFloat(nr.value))) {
          await rest.insert('commission_rates', { person_id: p.id, type: slug(nl.value.trim()), label: nl.value.trim(),
            rate: Math.min(100, Math.max(0, parseFloat(nr.value))) / 100, sort_order: inputs.length + 1 });
        }
        rerender();
      } catch (err) { msg.className = 'err'; msg.textContent = `Couldn't save: ${err.message}`; save.disabled = false; }
    });
    return el('details.cm-manage', {},
      el('summary', `${p.name} · ${p.email}`),
      el('div.cm-rates', {}, ...inputs.map((x) => x.row), el('div.field.cm-rate', {}, el('label', 'Delivery pay per run ($)'), dp)),
      el('div.cm-rates', {}, el('div.field', {}, el('label', 'Add an order type'), nl), el('div.field', {}, el('label', 'Rate (%)'), nr)),
      el('div.btn-row', {}, save), msg,
      el('p.hint', 'Rate changes apply to orders logged afterward. Saved orders keep their rate.'));
  }

  function addPersonForm() {
    const f = { name: el('input', { placeholder: 'Hannah' }), email: el('input', { type: 'email', placeholder: 'hannah@tosspizzeria.com' }),
      label: el('input', { placeholder: 'New account' }), rate: el('input', { type: 'number', inputMode: 'decimal', step: '0.5', min: '0', placeholder: '10' }),
      dp: el('input', { type: 'number', inputMode: 'decimal', min: '0', value: '20' }) };
    const msg = el('p.ok-msg');
    const go = el('button.btn.btn-primary', { type: 'button' }, 'Add person');
    go.addEventListener('click', async () => {
      const name = f.name.value.trim(); const mail = f.email.value.trim().toLowerCase();
      const label = f.label.value.trim(); const rate = parseFloat(f.rate.value);
      msg.className = 'err';
      if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { msg.textContent = 'Add a name and their Google email.'; return; }
      if (!label || !Number.isFinite(rate)) { msg.textContent = 'Add a first order type and its rate. You can add more after.'; return; }
      go.disabled = true;
      try {
        const [p] = await rest.insert('commission_people', { name, email: mail, role: 'earner', delivery_pay: Math.max(0, parseFloat(f.dp.value) || 0), sort_order: people.length + 1 });
        await rest.insert('commission_rates', { person_id: p.id, type: slug(label), label, rate: Math.min(100, Math.max(0, rate)) / 100, sort_order: 1 });
        rerender();
      } catch (err) { msg.textContent = `Couldn't add: ${err.message}`; go.disabled = false; }
    });
    return el('details.cm-manage', {},
      el('summary', 'Add a person'),
      el('div.cm-rates', {}, el('div.field', {}, el('label', 'Name'), f.name), el('div.field', {}, el('label', 'Google email'), f.email)),
      el('div.cm-rates', {}, el('div.field', {}, el('label', 'First order type'), f.label), el('div.field', {}, el('label', 'Rate (%)'), f.rate)),
      el('div.field', {}, el('label', 'Delivery pay per run ($)'), f.dp),
      el('div.btn-row', {}, go), msg,
      el('p.hint', 'They sign in at manager.tosspizzeria.com with that Google account and land on Commissions. They don\'t need a manager PIN.'));
  }

  // ------------------------------------------------------------- tracker
  function renderTracker() {
    const p = person(state.view);
    const rs = ratesFor(p.id);
    const editing = state.editing ? entries.find((e) => e.id === state.editing) : null;
    if (editing) state.type = editing.type;
    if (!rs.some((r) => r.type === state.type)) state.type = rs[0]?.type ?? null;

    const f = {
      date: el('input', { type: 'date', value: editing?.order_date ?? todayISO() }),
      net: el('input', { type: 'number', inputMode: 'decimal', step: '0.01', min: '0', placeholder: '0.00', value: editing ? String(+editing.net) : '' }),
      cust: el('input', { type: 'text', maxLength: 200, autocomplete: 'off', placeholder: 'Who ordered', value: editing?.customer ?? '' }),
      del: el('input', { type: 'checkbox', checked: Boolean(editing?.delivered) }),
      tip: el('input', { type: 'number', inputMode: 'decimal', step: '0.01', min: '0', placeholder: '0.00', value: editing && +editing.tip ? String(+editing.tip) : '' }),
      note: el('textarea', { maxLength: 2000, placeholder: 'Toast check #, party name, promo code' }, editing?.notes ?? ''),
    };
    const preview = el('strong.cm-preview');
    const current = () => {
      const r = rs.find((x) => x.type === state.type);
      return { net: num(f.net.value), rate: r ? +r.rate : 0, delivered: f.del.checked, delivery_pay: +p.delivery_pay, tip: num(f.tip.value) };
    };
    const updatePreview = () => { preview.textContent = fmt(earn(current()).all); };

    const types = el('div.cm-types', { role: 'group', 'aria-label': 'Order type' });
    const drawTypes = () => {
      clear(types).append(...rs.map((r) => el('button', {
        type: 'button', class: r.type === state.type ? 'on' : '', 'aria-pressed': String(r.type === state.type),
        onclick: () => { state.type = r.type; drawTypes(); updatePreview(); },
      }, el('span', r.label), el('small', `${pct(r.rate)} commission`))));
      if (!rs.length) types.append(el('p.hint', 'No order types yet. Justin adds them under People and rates.'));
    };
    drawTypes();

    const msg = el('p.ok-msg', { role: 'status' });
    const save = el('button.btn.btn-primary', { type: 'submit', style: 'flex:1' }, editing ? 'Update order' : 'Save order');
    const cancel = editing ? el('button.btn', { type: 'button', onclick: () => { state.editing = null; rerender(); } }, 'Cancel') : null;
    const form = el('form', { noValidate: true },
      el('div.cm-rates', {}, el('div.field', {}, el('label', 'Date'), f.date), el('div.field.money', {}, el('label', 'Net order value ($)'), f.net)),
      el('div.field', {}, el('label', 'Customer or business'), f.cust),
      el('div.field', {}, el('label', 'Type'), types),
      el('label.cm-check', {}, f.del, el('span', `${p.name} ran the delivery`)),
      el('div.field.money', {}, el('label', 'Tip, delivery or pickup ($)'), f.tip),
      el('div.field', {}, el('label', 'Notes'), f.note),
      el('p.hint', 'EZ Cater and other third-party app orders aren\'t logged here.'),
      el('div.cm-earns', {}, el('span', 'This entry earns'), preview),
      el('div.btn-row', { style: 'margin-top:12px' }, save, cancel), msg);
    form.addEventListener('input', updatePreview);
    updatePreview();

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      msg.className = 'err';
      const cust = f.cust.value.trim();
      if (!state.type) { msg.textContent = 'Pick an order type.'; return; }
      if (!cust) { msg.textContent = 'Add who the order was for.'; f.cust.focus(); return; }
      if (!num(f.net.value)) { msg.textContent = 'Add the net order value.'; f.net.focus(); return; }
      const row = { person_id: p.id, order_date: f.date.value || todayISO(), customer: cust, type: state.type,
        net: num(f.net.value), delivered: f.del.checked, tip: num(f.tip.value), notes: f.note.value.trim() || null };
      save.disabled = true;
      try {
        if (editing) await rest.update('commission_entries', `id=eq.${editing.id}`, row);
        else await rest.insert('commission_entries', row);
        state.editing = null; state.wk = mondayOf(row.order_date);
        rerender();
      } catch (err) { msg.textContent = `Couldn't save: ${err.message}`; save.disabled = false; }
    });

    // Orders list
    const seg = el('div.btn-row', {}, ...['all', 'unpaid', 'paid'].map((k) => el(`button.btn.btn-sm${state.filter === k ? '.btn-primary' : ''}`, {
      type: 'button', 'aria-pressed': String(state.filter === k), onclick: () => { state.filter = k; rerender(); },
    }, k[0].toUpperCase() + k.slice(1))));
    const rows = list.filter((e) => state.filter === 'all' || (state.filter === 'paid' ? e.paid : !e.paid));
    const ul = el('ul.rowlist');
    for (const e of rows) {
      const x = earn(e);
      const bits = [`${fmt(e.net)} × ${pct(e.rate)}`, e.delivered ? `delivery ${fmt(e.delivery_pay)}` : '', x.t ? `tip ${fmt(x.t)}` : ''].filter(Boolean).join(' · ');
      const acts = el('div.btn-row', { style: 'margin-top:6px' });
      if (isAdmin) {
        acts.append(el('button.btn.btn-sm', { type: 'button', onclick: async (ev) => {
          ev.currentTarget.disabled = true;
          try { await rest.update('commission_entries', `id=eq.${e.id}`, { paid: !e.paid, paid_on: e.paid ? null : todayISO() }); rerender(); }
          catch (err) { msg.className = 'err'; msg.textContent = err.message; }
        } }, e.paid ? 'Mark unpaid' : 'Mark paid'));
      }
      if (isAdmin || !e.paid) {
        acts.append(el('button.btn.btn-sm', { type: 'button', onclick: () => { state.editing = e.id; rerender(); scrollTo(0, 0); } }, 'Edit'));
        const del = el('button.btn.btn-sm.btn-danger', { type: 'button' }, 'Delete');
        let armed = false;
        del.addEventListener('click', async () => {
          if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(() => { armed = false; del.textContent = 'Delete'; }, 4000); return; }
          del.disabled = true;
          try { await rest.remove('commission_entries', `id=eq.${e.id}`); rerender(); }
          catch (err) { msg.className = 'err'; msg.textContent = err.message; del.disabled = false; }
        });
        acts.append(del);
      }
      ul.append(el(`li.cm-order${e.paid ? '.paid' : ''}`, {},
        el('div.grow', {},
          el('div.nm', e.customer),
          el('div.meta', `${shortDay(e.order_date)} · ${typeLabel(e)} · ${bits}`),
          e.paid ? el('div.meta', { style: 'color:var(--ok);font-weight:600' }, `Paid${e.paid_on ? ` ${shortDay(e.paid_on)}` : ''}`) : null,
          e.notes ? el('div.meta', { style: 'overflow-wrap:anywhere' }, e.notes) : null,
          acts),
        el('div.cm-amt', fmt(x.all))));
    }
    if (!rows.length) ul.append(el('li', {}, el('p.hint', list.length ? 'Nothing here with this filter.' : `No orders logged for the week of ${weekLabel(state.wk)} yet.`)));

    const unpaid = list.filter((e) => !e.paid);
    const payAll = isAdmin && unpaid.length ? el('button.btn.btn-sm.btn-primary', { type: 'button', onclick: async (ev) => {
      ev.currentTarget.disabled = true;
      try {
        await rest.update('commission_entries', `id=in.(${unpaid.map((e) => e.id).join(',')})`, { paid: true, paid_on: todayISO() });
        rerender();
      } catch (err) { msg.className = 'err'; msg.textContent = err.message; ev.currentTarget.disabled = false; }
    } }, `Mark week paid (${fmt(sums(unpaid).all)})`) : null;
    const csv = el('button.btn.btn-sm', { type: 'button', onclick: () => {
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [['Date', 'Customer', 'Type', 'Net order value', 'Rate', 'Commission', 'Delivery pay', 'Tip', 'Total', 'Paid', 'Paid on', 'Notes'].join(',')]
        .concat([...list].reverse().map((e) => { const x = earn(e); return [e.order_date, q(e.customer), q(typeLabel(e)), (+e.net).toFixed(2), pct(e.rate),
          x.c.toFixed(2), x.d.toFixed(2), x.t.toFixed(2), x.all.toFixed(2), e.paid ? 'Yes' : 'No', e.paid_on || '', q(e.notes)].join(','); }));
      const a = el('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: `${p.name}-commissions-week-of-${state.wk}.csv` });
      document.body.append(a); a.click(); a.remove();
    } }, 'Download CSV');

    root.append(el('div.grid.grid-2', {},
      el('div.card', {}, el('div.card-head', {}, el('h2', editing ? 'Edit order' : 'Log an order')), el('div.card-body', {}, form)),
      el('div.card', {},
        el('div.card-head', {}, el('h2', 'Orders this week'), el('span.spacer'), seg),
        el('div.card-body.tight', {}, ul),
        el('div.card-body', {}, el('div.btn-row', {}, payAll, csv)))));
    if (editing) f.cust.focus();
  }
}

/**
 * Home-screen card for the owner: this pay week's commission per person, with
 * a tap through to that person's week. Returns null for anyone who isn't the
 * commission admin, or if the commission tables can't be read.
 */
export async function commissionHomeCard() {
  const rest = sbClient();
  if (!rest) return null;
  try {
    const email = String(rest.email || '').toLowerCase();
    const people = await rest.select('commission_people', 'select=*&active=eq.true&order=sort_order');
    const me = people.find((p) => p.email === email);
    if (!me || me.role !== 'admin') return null;
    const wk = mondayOf(todayISO());
    const entries = await rest.select('commission_entries',
      `select=person_id,net,rate,delivered,delivery_pay,tip,paid&order_date=gte.${wk}&order_date=lte.${shiftDate(wk, 6)}`);
    const earners = people.filter((p) => p.role === 'earner');
    const total = sums(entries);
    const open = (id) => { state.view = id; state.wk = wk; state.editing = null; location.hash = `#/commissions/${wk}`; };

    const ul = el('ul.rowlist');
    for (const p of earners) {
      const mine = entries.filter((e) => e.person_id === p.id);
      const ps = sums(mine);
      ul.append(el('li', { style: 'cursor:pointer', onclick: () => open(p.id) },
        el('div.grow', {},
          el('div.nm', p.name),
          el('div.meta', mine.length
            ? `${mine.length} order${mine.length === 1 ? '' : 's'} · ${ps.unpaid > 0 ? `${fmt(ps.unpaid)} not yet paid` : 'all paid'}`
            : 'no orders yet this week')),
        el('div.cm-amt', fmt(ps.all))));
    }
    if (!earners.length) ul.append(el('li', {}, el('p.hint', 'No one has a commission tracker yet.')));

    return el('div.card', {},
      el('div.card-head', {},
        el('h2', `Commissions · week of ${weekLabel(wk)}`), el('span.spacer'),
        el('span.progress', `${fmt(total.all)} total`)),
      el('div.card-body.tight', {}, ul),
      el('div.card-body', {}, el('div.btn-row', {},
        el('a.btn.btn-sm', { href: `#/commissions/${wk}`, onclick: () => { state.view = 'all'; state.wk = wk; } }, 'Open Commissions'))));
  } catch {
    return null;
  }
}
