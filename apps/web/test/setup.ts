import 'fake-indexeddb/auto';

// jsdom does not implement layout or scrolling; the browser e2e tests cover real scrolling.
Element.prototype.scrollIntoView = function scrollIntoView() {};
