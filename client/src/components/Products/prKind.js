// The product request as a document type for the shared review screens
// (KitList, KitReview, KitHistory) — see TrainingKits/kinds.js.
import { routesFor } from '../TrainingKits/kinds';
import { fmtProductNo, normalize, diffData } from './productModel';

export const PRODUCT_KIND = {
  key: 'product',
  m: true, // طلب — masculine
  routes: routesFor('/product-requests', 'requests'),
  fmtNo: fmtProductNo,
  icon: '🧩',
  the: 'طلب المنتج',
  a: 'طلب إنشاء منتج',
  untitled: 'منتج بلا اسم',
  docTab: '📄 طلب المنتج',
  archive: '«المنتجات المعتمدة»',
  approvedMine: ' يمكنك البدء في التصنيع وفق الخطة والتكلفة المعتمدة.',
  normalize,
  diff: diffData,
  filesOf: (s) => s.attachments.map(f => ({ ...f, label: 'المرفقات' })),
  imagesOf: (s) => s.images.map(im => ({ id: im.fileId, fileId: im.fileId, name: im.name, caption: im.caption || 'صورة التصميم', code: '' })),
  partsOf: () => []
};
