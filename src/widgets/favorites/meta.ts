import { translate } from '../../ui/store';
export const favoritesMeta = {
  id: 'favorites',
  get title() {
    return translate('收藏', 'Favorites');
  },
  icon: 'star',
};
