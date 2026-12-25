/** Script du thème : pose la classe annoncée par « f2wp-reveal-… » quand l'élément entre à l'écran. */
export const REVEAL_SCRIPT = String.raw`/* Apparition au défilement. Généré par F2WP. */
( function () {
	const NAME = /^(a-)?f2wp-reveal-(.+)$/;
	const targets = new Map();
	const show = ( element ) => element.classList.forEach( ( name ) => {
		const found = name.match( NAME );
		if ( found ) {
			element.classList.add( ( found[ 1 ] || '' ) + found[ 2 ] );
		}
	} );
	const observer = new IntersectionObserver( ( entries ) => entries.forEach( ( entry ) => {
		if ( entry.isIntersecting ) {
			show( targets.get( entry.target ) );
			observer.unobserve( entry.target );
		}
	} ), { rootMargin: '0px 0px -8% 0px' } );
	document.querySelectorAll( '[class*="f2wp-reveal-"]' ).forEach( ( element ) => {
		// Le conteneur d'un bouton ou d'une image n'a pas de boîte : on suit son contenu.
		const box = element.getClientRects().length || ! element.firstElementChild ? element : element.firstElementChild;
		targets.set( box, element );
		observer.observe( box );
	} );
}() );
`;
