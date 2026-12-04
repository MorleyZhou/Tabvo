import { translate } from '../../ui/store';
export const todosMeta = {
  id: 'todos',
  get title() {
    return translate('待办清单', 'To-do lists');
  },
  icon: 'list-checks',
};
