import type { SidebarComponent } from '../host/types';
// An intentionally empty component proving that the host assumes no notes API.
const empty: SidebarComponent = {
  id: 'empty',
  title: '空组件 / Empty component',
  icon: 'square',
  mount() {},
  unmount() {},
  onActivate() {},
  onDeactivate() {},
};
export default empty;
