// Shared interface primitives. Paths are drawn on a 24 × 24 grid.
const iconPaths = {
  sidebar:'M3 4h18v16H3zM9 4v16',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  hide:'M2 2l20 20M8 5Q16 2 22 12l-3 4M16 18Q8 22 2 12l3-4m4 1a4 4 0 0 0 6 6',
  plan: 'M3 3.5h18v17H3zM3 10h6m4 0h8M9 10V3.5M15 10v5m0 3v2.5M8 16h2v4',
  cube: 'M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  compare: 'M9 4H4v16h5m6-16h5v16h-5M12 2v20M6.5 12h2m7 0h2',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  report: 'M5 2.5h9l5 5v14H5zM14 2.5V8h5M9 12h6m-6 4h6',
  moon: 'M20.6 14.2A9.1 9.1 0 0 1 9.8 3.4a9 9 0 1 0 10.8 10.8Z',
  sun: 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5',
  help: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM9.5 9a2.6 2.6 0 1 1 4.1 2.1c-1.4 1-1.6 1.3-1.6 2.5M12 17h.01',
  info: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 11v5m0-9v.2',
  alert: 'M10.3 4.5a2 2 0 0 1 3.4 0l8 13.3a1.9 1.9 0 0 1-1.7 2.7H4a1.9 1.9 0 0 1-1.7-2.7ZM12 9v4m0 3.6h.01',
  down:'m6 9 6 6 6-6', right:'m9 6 6 6-6 6', arrow:'M4 12h16m-6-6 6 6-6 6',
  new:'M13 21H4V3h10l5 5v4M14 3v5h5m-1 7v7m-3.5-3.5h7',
  folder:'M3 18V5h6l2 2h9v3M3 19l2-9h17l-2 9Z',
  edit:'M15.7 4.1a3 3 0 0 1 4.2 4.2L8 20l-5 1 1-5ZM14 6l4 4',
  flag:'M5 21V4m0 0c5-5 9 4 15 0v10c-6 4-10-5-15 0',
  save:'M3.5 3.5h13l4 4v13h-17zM8 3.5V9h8V3.5M8 20v-7h8v7',
  export:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  upload:'M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5',
  image:'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 5M10 8.5a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  list:'M3 4h18v16H3zM3 9h18M3 14.5h18M9 9v11',
  box:'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
  cursor:'M4 3l16 8-7 2.1L10 21Z',
  hand:'M6 12V7a1.7 1.7 0 0 1 3.4 0v3-6a1.7 1.7 0 0 1 3.4 0v6-5a1.7 1.7 0 0 1 3.4 0v6-3a1.7 1.7 0 0 1 3.4 0v7a7 7 0 0 1-7 7h-.8c-3.1 0-4.5-1.6-6-3.8l-3.2-4.7c-1.5-2.4 1-3.9 2.7-2l2 2.3',
  wifi:'M2 7a16 16 0 0 1 20 0M5.5 10.5a11 11 0 0 1 13 0M9 14a6 6 0 0 1 6 0M13.2 18a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0Z',
  wall:'M3 4h18v16H3ZM3 9.4h18M3 14.6h18M12 4v5m-5 .5v5m10-5v5M12 15v5',
  area:'M4 4h4m4 0h3m4 0h1v3m0 4v3m0 4v2h-3m-4 0h-3m-4 0H4v-3m0-4v-3m0-4V4m4 4h8v8H8z',
  ruler:'M2 15 15 2l7 7L9 22ZM6 11l3 3m0-6 2 2m1-5 3 3',
  scan:'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M3 12h18M8 9V7h8v2m0 6v2H8v-2',
  undo:'M8.5 5 3 10l5.5 5M3 10h12a5 5 0 0 1 0 10h-3',
  redo:'M15.5 5 21 10l-5.5 5M21 10H9a5 5 0 0 0 0 10h3',
  floors:'m2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
  heat:'M21 9c0 6-6 12-12 12-5 0-7-3-7-8C2 7 8 2 14 2c4 0 7 3 7 7ZM17 10c0 3-4 7-7 7s-4-2-4-4c0-4 4-7 7-7 2 0 4 1 4 4Zm-4 1a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0Z',
  settings:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M5 5l14 14M5 19 19 5',
  eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  fit:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M8 8h8v8H8Z',
  sort:'M3 5h11M3 10h8m-8 5h5m9-10v14m-4-4 4 4 4-4',
  panel:'M3 4h18v16H3zM3 14h18',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  check:'M4.5 12 10 18 20 6',
  outline:'M5 6h6m2 2v3m2 2h4m2 2v4m-2 2H5M3 19V8M1 4h4v4H1zm10 0h4v4h-4zm0 7h4v4h-4zm8 0h4v4h-4zm0 8h4v4h-4zM1 19h4v4H1z',
  locate:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 1v6m0 10v6M1 12h6m10 0h6',
}
function icon(key) {
  return '<svg aria-hidden="true" class="glyph" viewBox="0 0 24 24"><path d="' + iconPaths[key] + '"/></svg>'
}
const escapeText = v => String(v ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch])

let toastTimer
function notifyUser(text, level = 'info') {
  const toast = $('toast')
  const host = [...document.querySelectorAll('dialog[open]:not(#fileProgress,#view)')].at(-1) || document.body
  if (toast.parentNode !== host) host.append(toast)
  toast.textContent = text
  toast.hidden = false
  toast.dataset.level = level
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.hidden = true }, level === 'error' ? 6600 : 3900)
}

// Modal fields are created as DOM nodes so project text is never HTML.
function askOptions(title, fields = [], { note = '', accept = '确定', danger = false } = {}) {
  const dialog = $('promptDialog'), root = $('promptFields')
  $('promptTitle').textContent = title
  $('promptBody').textContent = note
  $('promptBody').hidden = !note
  $('promptAccept').textContent = accept
  $('promptAccept').className = danger ? 'destructive' : 'primary'
  root.replaceChildren()
  const inputs = fields.map(({ name, value = '', type = 'text', options, min, max, step, optional }) => {
    const label = document.createElement('label')
    label.textContent = name
    const input = document.createElement(options ? 'select' : 'input')
    if (options) options.forEach((text, i) => input.add(new Option(text, i)))
    else {
      input.type = type
      if (type === 'number') input.step = step || 'any'
      if (min != null) input.min = min
      if (max != null) input.max = max
      if (type === 'text') input.maxLength = 120
    }
    input.required = !optional
    input.value = value
    input.oninput = () => input.setCustomValidity('')
    label.append(input)
    root.append(label)
    return input
  })
  return new Promise(resolve => {
    let data = null
    dialog.onclose = () => resolve(data)
    $('promptCancel').onclick = () => dialog.close()
    $('promptForm').onsubmit = e => {
      e.preventDefault()
      for (const input of inputs) if (input.required && !input.value.trim()) {
        input.setCustomValidity('请填写此项')
        input.reportValidity()
        return
      }
      data = inputs.map(input => input.type === 'number' ? input.valueAsNumber : input.value.trim())
      dialog.close()
    }
    dialog.showModal()
    const first = inputs[0] || $(danger ? 'promptCancel' : 'promptAccept')
    first.focus()
    first.select?.()
  })
}
async function askText(title, name, value = '', detail = {}) {
  return (await askOptions(title, [{ name, value, ...detail }], detail))?.[0]
}
async function confirmAction(title, note, accept, danger = false) {
  return !!(await askOptions(title, [], { note, accept, danger }))
}
