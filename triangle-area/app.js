// Tab switching
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(tab.dataset.tab).classList.add('active');
    clearResult();
  });
});

function showResult(area) {
  const box = document.getElementById('result-box');
  document.getElementById('result-value').textContent = formatNumber(area);
  document.getElementById('result-error').textContent = '';
  box.classList.add('has-result');
}

function showError(msg) {
  document.getElementById('result-value').textContent = '—';
  document.getElementById('result-error').textContent = msg;
  document.getElementById('result-box').classList.remove('has-result');
}

function clearResult() {
  document.getElementById('result-value').textContent = '—';
  document.getElementById('result-error').textContent = '';
  document.getElementById('result-box').classList.remove('has-result');
}

function formatNumber(n) {
  if (Number.isInteger(n)) return n.toString();
  return parseFloat(n.toFixed(4)).toString();
}

function getPositive(id) {
  const val = parseFloat(document.getElementById(id).value);
  if (isNaN(val) || val <= 0) return null;
  return val;
}

// Metodo 1: Base e Altezza
function calcBaseHeight() {
  const b = getPositive('bh-base');
  const h = getPositive('bh-height');
  if (b === null || h === null) {
    showError('Inserisci valori positivi per base e altezza.');
    return;
  }
  showResult((b * h) / 2);
}

// Metodo 2: Formula di Erone
function calcHeron() {
  const a = getPositive('ts-a');
  const b = getPositive('ts-b');
  const c = getPositive('ts-c');
  if (a === null || b === null || c === null) {
    showError('Inserisci valori positivi per tutti e tre i lati.');
    return;
  }
  // Verifica triangolo
  if (a + b <= c || a + c <= b || b + c <= a) {
    showError('I lati non formano un triangolo valido.');
    return;
  }
  const s = (a + b + c) / 2;
  const area = Math.sqrt(s * (s - a) * (s - b) * (s - c));
  showResult(area);
}

// Metodo 3: 2 Lati e Angolo
function calcAngle() {
  const a = getPositive('sa-a');
  const b = getPositive('sa-b');
  const angleDeg = parseFloat(document.getElementById('sa-angle').value);

  if (a === null || b === null) {
    showError('Inserisci valori positivi per i lati.');
    return;
  }
  if (isNaN(angleDeg) || angleDeg <= 0 || angleDeg >= 180) {
    showError("L'angolo deve essere compreso tra 0° e 180° (esclusi).");
    return;
  }
  const angleRad = (angleDeg * Math.PI) / 180;
  showResult((a * b * Math.sin(angleRad)) / 2);
}

// Calcolo con Enter
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const activeTab = document.querySelector('.tab.active')?.dataset.tab;
  if (activeTab === 'base-height') calcBaseHeight();
  else if (activeTab === 'three-sides') calcHeron();
  else if (activeTab === 'two-sides-angle') calcAngle();
});
