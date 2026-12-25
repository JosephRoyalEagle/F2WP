/** Script du thème : le bouton de menu du site ouvre le menu WordPress. */
export const BURGER_SCRIPT = String.raw`/* Bouton de menu. Généré par F2WP. */
( function () {
	const menu = document.querySelector( '.f2wp-burger-nav .wp-block-navigation__responsive-container' );
	const opener = document.querySelector( '.f2wp-burger-nav .wp-block-navigation__responsive-container-open' );
	const buttons = document.querySelectorAll( '.f2wp-burger' );
	if ( ! menu || ! opener ) {
		return;
	}
	const isOpen = () => menu.classList.contains( 'is-menu-open' );
	let last;
	buttons.forEach( ( button ) => button.addEventListener( 'click', () => {
		last = button;
		opener.click();
	} ) );
	let before = isOpen();
	new MutationObserver( () => {
		if ( before === isOpen() ) {
			return;
		}
		before = isOpen();
		buttons.forEach( ( button ) => button.setAttribute( 'aria-expanded', before ) );
		if ( ! before && last ) {
			last.focus( { preventScroll: true } );
		}
	} ).observe( menu, { attributes: true, attributeFilter: [ 'class' ] } );
}() );
`;
