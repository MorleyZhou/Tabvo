import { useState } from 'react';
import { renderApp } from '../../src/ui/bootstrap';
import { Settings } from '../../src/components/Settings';
function Options() {
  const [open, setOpen] = useState(true);
  return (
    <main className="options-app">
      <img src="/brand/tabvo-symbol.svg" width="64" height="64" alt="Tabvo" />
      <h1>Tabvo</h1>
      <button className="primary" onClick={() => setOpen(true)}>
        设置 / Settings
      </button>
      <Settings open={open} onOpenChange={setOpen} />
    </main>
  );
}
renderApp(<Options />);
