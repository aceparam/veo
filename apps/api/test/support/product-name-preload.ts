// Loaded by Node before the service (`node --import <this file> src/main.ts`)
// in the tests that start the real service under a product name other than
// the catalogue's. It replaces the name in this one process, with the text
// the test gives in TEST_PRODUCT_NAME.
//
// The product's name is not a setting: the service reads no variable for it,
// and the only way to try another name is to change the catalogue. A test
// cannot do that, so it changes the catalogue's object from outside, with an
// option of the node command. The file lives with the tests and is not part
// of what is deployed.
import { en } from '@app/i18n';

const name = process.env.TEST_PRODUCT_NAME;
if (name === undefined) throw new Error('TEST_PRODUCT_NAME is not set.');

(en as { 'product.name': string })['product.name'] = name;
