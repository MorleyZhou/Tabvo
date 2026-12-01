import { useState } from 'react';
import { renderApp } from '../../src/ui/bootstrap';
import { Settings } from '../../src/components/dialogs/Settings';
import { Button } from '../../src/components/ui/button';
function Options() {
  const [open, setOpen] = useState(true);
  return (
    <main className="options-app">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet="/brand/tabvo-symbol-reversed.svg" />
        <img src="/brand/tabvo-symbol.svg" width="64" height="64" alt="Tabvo" />
      </picture>
      <h1>Tabvo</h1>
      <Button onClick={() => setOpen(true)}>设置 / Settings</Button>
      <Settings open={open} onOpenChange={setOpen} />
    </main>
  );
}
renderApp(<Options />);
