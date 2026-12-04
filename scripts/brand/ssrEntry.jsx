// Renders the brand components to plain markup, for the boot loader in
// index.html, the preview sheet and the tests. Bundled by brandSsr.mjs.
import { renderToStaticMarkup } from 'react-dom/server';
import FinLoader from '../../src/components/brand/FinLoader.jsx';
import SplashScreen from '../../src/components/SplashScreen.jsx';
import LoadingSpinner from '../../src/components/LoadingSpinner.jsx';
import { FinMark, FinTile, Wordmark } from '../../src/components/brand/Brand.jsx';

export const bootLoader = () => renderToStaticMarkup(<FinLoader fullScreen clipId="sf-boot-clip" />);
export const loader = (props = {}) => renderToStaticMarkup(<FinLoader {...props} />);
export const spinner = () => renderToStaticMarkup(<LoadingSpinner />);
export const splash = () => renderToStaticMarkup(<SplashScreen onComplete={() => {}} />);
export const finMark = (props = {}) => renderToStaticMarkup(<FinMark {...props} />);
export const finTile = (props = {}) => renderToStaticMarkup(<FinTile {...props} />);
export const wordmark = (props = {}) => renderToStaticMarkup(<Wordmark {...props} />);
