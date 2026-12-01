import { translate } from '../../ui/store';
export const notesMeta = {
  id: 'notes',
  get title() {
    return translate('便笺', 'Notes');
  },
  icon: 'notebook',
};
