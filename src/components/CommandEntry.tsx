import { useState } from 'react';
import {
  MagnifyingGlass,
  Notebook,
  Star,
  GearSix,
  ClockCounterClockwise,
  ArrowRight,
} from '@phosphor-icons/react';
import { Modal } from '../ui/primitives';
import { useT, act } from '../ui/store';
import { openSidebarView } from '../platform/browser';
export function CommandEntry({
  open,
  onOpenChange,
  onSettings,
  onSessions,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onSettings: () => void;
  onSessions: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const commands = [
    {
      title: t('打开收藏侧栏', 'Open favorites sidebar'),
      icon: Star,
      action: () => act(openSidebarView('favorites')),
    },
    {
      title: t('打开便笺', 'Open notes'),
      icon: Notebook,
      action: () => act(openSidebarView('notes')),
    },
    {
      title: t('新建便笺', 'New note'),
      icon: Notebook,
      action: () => act(openSidebarView('notes', { create: true })),
    },
    { title: t('本机会话', 'Local sessions'), icon: ClockCounterClockwise, action: onSessions },
    { title: t('设置', 'Settings'), icon: GearSix, action: onSettings },
  ].filter((command) => command.title.toLowerCase().includes(query.toLowerCase()));
  function run(action: () => void) {
    action();
    onOpenChange(false);
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('快速命令', 'Quick commands')}
      description={t('搜索 Tabvo 内部操作。', 'Find actions in your Tabvo workspace.')}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const first = commands[0];
          if (first) run(first.action);
        }}
      >
        <label className="command-search">
          <MagnifyingGlass size={18} />
          <input
            autoFocus
            placeholder={t('你想做什么？', 'What would you like to do?')}
            aria-label={t('搜索命令', 'Search commands')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </form>
      <div className="command-results">
        {commands.map((command) => (
          <button key={command.title} onClick={() => run(command.action)}>
            <command.icon size={18} />
            <span>{command.title}</span>
            <ArrowRight size={15} />
          </button>
        ))}
        {!commands.length && <p className="muted">{t('没有匹配的命令', 'No matching commands')}</p>}
      </div>
    </Modal>
  );
}
