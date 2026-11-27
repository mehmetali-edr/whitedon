// Lets the browser's built-in page translation (e.g. Chrome → Turkish) run
// without crashing React. Translation swaps text nodes for <font> wrappers;
// when React later removes or inserts next to a node it rendered, the DOM
// throws "removeChild: not a child of this node". This well-known guard
// (react issue #11538) makes those two calls tolerant instead of fatal.
const script = `(function(){
  if (typeof Node !== "function" || Node.prototype.__wdGuard) return;
  Node.prototype.__wdGuard = true;
  var rc = Node.prototype.removeChild;
  Node.prototype.removeChild = function (child) {
    if (child.parentNode !== this) return child;
    return rc.apply(this, arguments);
  };
  var ib = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function (node, ref) {
    if (ref && ref.parentNode !== this) return ib.call(this, node, null);
    return ib.apply(this, arguments);
  };
})();`;

export default function TranslateGuard() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
