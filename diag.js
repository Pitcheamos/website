// pitcheamos.com/diagnostico: sends the B2C diagnostic form to the worker (Contact + Deal, segment b2c),
// then to the HubSpot form (notification + Comments). Based on b2b.js.
// Sends the site's contact forms to HubSpot (Forms API, no cookies) and then
// goes to the thank-you page set in the form's action.
(function () {
  var PORTAL = '52333636';
  var FORM = '714b9459-f62c-4390-b27a-7ced277ab845';
  var URL = 'https://api.hsforms.com/submissions/v3/integration/submit/' + PORTAL + '/' + FORM;
  var SKIP = { 'form-name': 1, 'subject': 1, 'bot-field': 1, 'nombre': 1, 'email': 1, 'telefono': 1, 'cvfile': 1 };
  var MAX_CV = 5 * 1024 * 1024;
  var en = document.documentElement.lang === 'en';
  // Cloudflare Worker that creates Company + Contact + Deal in HubSpot (set after deploying it).
  var WORKER = 'https://pitcheamos-b2b.hola-fb1.workers.dev';

  document.querySelectorAll('form[data-hs]').forEach(function (form) {
    // "Otro" in the difficulties: show a required free-text field.
    var otro = form.querySelector('#difOtro'), otroBox = form.querySelector('#difOtroBox');
    var otroInput = otroBox && otroBox.querySelector('input');
    if (otro && otroBox) otro.addEventListener('change', function () {
      otroBox.hidden = !otro.checked; otroInput.required = otro.checked;
      if (otro.checked) otroInput.focus();
    });
    // Currency list: every ISO currency from the browser (Intl), named in the page language,
    // with the most common ones on top. If the browser can't, the static list in the HTML stays.
    var cur = form.querySelector('select[name=moneda]');
    try {
      if (cur && Intl.supportedValuesOf && Intl.DisplayNames) {
        var dn = new Intl.DisplayNames([en ? 'en' : 'es'], { type: 'currency' });
        var label = function (c) { var n = dn.of(c); n = n.charAt(0).toUpperCase() + n.slice(1); return n + ' (' + c + ')'; };
        var top = ['MXN', 'USD', 'ARS', 'COP', 'CLP', 'PEN', 'UYU', 'BRL', 'EUR', 'CAD', 'GBP'];
        var all = Intl.supportedValuesOf('currency').filter(function (c) { return top.indexOf(c) < 0; })
          .map(function (c) { return [c, label(c)]; })
          .sort(function (a, b) { return a[1].localeCompare(b[1], en ? 'en' : 'es'); });
        var html = '<option value="">' + (en ? 'Choose an option' : 'Elegí una opción') + '</option>';
        html += '<optgroup label="' + (en ? 'Most used' : 'Más usadas') + '">' + top.map(function (c) { return '<option value="' + c + '">' + label(c) + '</option>'; }).join('') + '</optgroup>';
        html += '<optgroup label="' + (en ? 'All currencies' : 'Todas las monedas') + '">' + all.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</optgroup>';
        cur.innerHTML = html;
      }
    } catch (err) {}

    // CV size check when the file is picked (5 MB max).
    var cvInput = form.querySelector('input[name=cvfile]');
    if (cvInput) cvInput.addEventListener('change', function () {
      var f = cvInput.files && cvInput.files[0];
      cvInput.setCustomValidity(f && f.size > MAX_CV ? (en ? 'The file is larger than 5 MB. Try exporting it again as a PDF.' : 'El archivo pesa más de 5 MB. Probá exportarlo de nuevo en PDF.') : '');
      if (f && f.size > MAX_CV) cvInput.reportValidity();
    });

    // Multi-step: validate each step before moving on (form has novalidate).
    var steps = [].slice.call(form.querySelectorAll('.step'));
    var cur = 0;
    var next = form.querySelector('#nextBtn'), back = form.querySelector('#backBtn'), send = form.querySelector('#sendBtn');
    var li = form.querySelector('input[name=linkedin]');
    // LinkedIn: the field only takes the username; if someone pastes the full URL, keep just the username.
    function liUser(v) {
      v = String(v || '').trim();
      var m = v.match(/linkedin\.com\/(?:in|pub)\/([^\/?#\s]+)/i);
      if (m) v = m[1];
      return v.replace(/^@/, '').replace(/[\/?#].*$/, '');
    }
    if (li) {
      li.addEventListener('input', function () { li.setCustomValidity(''); });
      li.addEventListener('change', function () { li.value = liUser(li.value); });
      li.addEventListener('paste', function () { setTimeout(function () { li.value = liUser(li.value); }, 0); });
    }
    function stepError(el, msg) {
      var box = form.querySelector('.step-error');
      if (!box) { box = document.createElement('p'); box.className = 'step-error'; form.querySelector('.stepnav').before(box); }
      box.textContent = msg || '';
      box.hidden = !msg;
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(function () { try { el.focus({ preventScroll: true }); el.reportValidity(); } catch (e) {} }, 350); }
    }
    function validStep(step) {
      stepError(null, '');
      if (li && step.contains(li) && li.value.trim()) {
        li.value = liUser(li.value);
        if (!/^[\w\-%À-ÿ.]{3,100}$/.test(li.value)) li.setCustomValidity(en ? 'Type only your LinkedIn username, e.g. jane-doe-123.' : 'Escribí solo tu usuario de LinkedIn, por ejemplo juan-perez-123.');
      }
      var els = step.querySelectorAll('input,select,textarea');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.closest('[hidden]') && el.closest('[hidden]') !== step) continue;
        if (!el.checkValidity()) {
          var lab = el.closest('label');
          var name = lab ? (lab.querySelector('span') || lab).textContent.trim().split('\n')[0].replace(/\s+/g, ' ').slice(0, 80) : '';
          stepError(el, (en ? 'Check this field: ' : 'Revisá este campo: ') + name + (el.validationMessage ? ' — ' + el.validationMessage : ''));
          return false;
        }
      }
      var groups = step.querySelectorAll('.checks[data-req]');
      for (var j = 0; j < groups.length; j++) {
        var first = groups[j].querySelector('input');
        if (!groups[j].querySelector('input:checked')) {
          first.setCustomValidity(en ? 'Pick at least one option.' : 'Elegí al menos una opción.');
          stepError(first, en ? 'Pick at least one option in each multiple-choice question.' : 'Elegí al menos una opción en cada pregunta de opción múltiple.');
          groups[j].addEventListener('change', function (ev) { ev.currentTarget.querySelector('input').setCustomValidity(''); }, { once: true });
          return false;
        }
      }
      return true;
    }
    function show(i) {
      steps.forEach(function (s, k) { s.hidden = k !== i; });
      cur = i;
      var n = form.querySelector('#stepNum'), nm = form.querySelector('#stepName'), bar = form.querySelector('#pbar');
      if (n) n.textContent = (en ? 'Step ' : 'Paso ') + (i + 1) + (en ? ' of ' : ' de ') + steps.length;
      if (nm) nm.textContent = steps[i].getAttribute('data-name') || '';
      if (bar) bar.style.width = ((i + 1) / steps.length * 100) + '%';
      if (back) back.hidden = i === 0;
      if (next) next.hidden = i === steps.length - 1;
      if (send) send.hidden = i !== steps.length - 1;
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (steps.length > 1) {
      if (next) next.addEventListener('click', function () {
        if (!validStep(steps[cur])) return;
        if (window.amplitude) { try { window.amplitude.track('Diagnostic Step Completed', { step: cur + 1, step_name: steps[cur].getAttribute('data-name') }); } catch (err) {} }
        show(cur + 1);
      });
      if (back) back.addEventListener('click', function () { show(cur - 1); });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      for (var k = 0; k < steps.length; k++) {
        if (!validStep(steps[k])) { if (k !== cur) { show(k); validStep(steps[k]); } return; }
      }
      var data = new FormData(form);
      var thanks = form.getAttribute('action') || '/';
      if (data.get('bot-field')) { location.href = thanks; return; }
      var cv = data.get('cvfile');

      // Everything that isn't name, email or phone goes into the Message field.
      var lines = ['Form: ' + (data.get('form-name') || form.getAttribute('name')), 'Page: ' + location.pathname];
      data.forEach(function (v, k) { if (!SKIP[k] && String(v).trim()) lines.push(k + ': ' + v); });
      if (cv && cv.name) lines.push('cv: ' + cv.name + ' (attached to the deal)');

      var fields = [
        { name: 'firstname', value: data.get('nombre') || '' },
        { name: 'email', value: data.get('email') || '' },
        { name: 'message', value: lines.join('\n') },
        { name: 'comments', value: lines.join('\n') }
      ];
      if (data.get('telefono')) {
        fields.push({ name: 'phone', value: data.get('telefono') });
        fields.push({ name: 'mobilephone', value: data.get('telefono') });
      }

      // Amplitude: tie this visitor (and their replays) to the lead.
      if (window.amplitude) {
        try {
          window.amplitude.setUserId(String(data.get('email') || '').trim().toLowerCase() || undefined);
          window.amplitude.track('Lead Submitted', {
            form: data.get('form-name') || form.getAttribute('name'),
            page: location.pathname,
            has_phone: !!data.get('telefono'),
            moment: data.get('momento') || undefined
          });
        } catch (err) {}
      }

      var btn = form.querySelector('button[type=submit]');
      var label = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = en ? 'Sending…' : 'Enviando…'; }

      var payload = {};
      if (li && li.value.trim()) data.set('linkedin', 'https://www.linkedin.com/in/' + liUser(li.value) + '/');
      data.forEach(function (v, k) { if (k !== 'cvfile') payload[k] = payload[k] ? payload[k] + ', ' + v : v; });
      try { sessionStorage.setItem('pitch_lead', JSON.stringify({ name: payload.nombre || '', email: payload.email || '' })); } catch (err) {}
      var readCv = (cv && cv.size) ? new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { res({ name: cv.name, type: cv.type || 'application/octet-stream', data: String(fr.result).split(',')[1] }); };
        fr.onerror = function () { res(null); };
        fr.readAsDataURL(cv);
      }) : Promise.resolve(null);
      var toWorker = WORKER
        ? readCv.then(function (file) {
            if (file) payload.cv_file = file;
            return fetch(WORKER, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
          }).catch(function () {})
        : Promise.resolve();

      toWorker.then(function () { return fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: fields, context: { pageUri: location.href, pageName: document.title } })
      }); }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        location.href = thanks;
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = label; }
        var msg = form.querySelector('.hs-error') || document.createElement('p');
        msg.className = 'small hs-error';
        msg.style.color = '#C0392B';
        msg.textContent = en
          ? 'Something went wrong. Please try again or email hola@pitcheamos.com.'
          : 'Algo falló. Probá de nuevo o escribime a hola@pitcheamos.com.';
        form.appendChild(msg);
      });
    });
  });
})();
