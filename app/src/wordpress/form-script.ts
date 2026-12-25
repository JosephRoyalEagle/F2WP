/** Script du thème : réunit les champs d'un formulaire dans un message, puis ouvre WhatsApp ou la messagerie. */
export const FORM_SCRIPT = String.raw`/* Formulaires envoyés par WhatsApp ou par e-mail. Généré par F2WP. */
( function () {
	const CHANNEL = '[data-f2wp-whatsapp],[data-f2wp-email]';
	const clean = ( text ) => text.replace( /\s+/g, ' ' ).trim().replace( /[\s*:]+$/, '' );
	const colon = /^fr\b/i.test( document.documentElement.lang ) ? ' :' : ':';

	function textOf( node ) {
		if ( ! node ) {
			return '';
		}
		const copy = node.cloneNode( true );
		copy.querySelectorAll( 'input,select,textarea,button' ).forEach( ( x ) => x.remove() );
		return clean( copy.textContent );
	}

	function labelOf( field ) {
		return textOf( field.labels && field.labels[ 0 ] ) || clean( field.getAttribute( 'aria-label' ) || field.placeholder || field.name || '' );
	}

	function read( form ) {
		const entries = [];
		const add = ( label, value, name ) => {
			const same = entries.find( ( x ) => x.label === label && x.name === name && name );
			if ( ! label || ! value ) {
				return;
			}
			if ( same ) {
				same.value += ', ' + value;
			} else {
				entries.push( { label, value, name } );
			}
		};
		const fields = Array.from( form.elements );
		for ( const field of fields ) {
			if ( field.matches( ':disabled' ) || ! field.matches( 'input,select,textarea' ) || /^(submit|image|button|reset|file|password|hidden)$/.test( field.type ) ) {
				continue;
			}
			if ( 'radio' === field.type || 'checkbox' === field.type ) {
				if ( ! field.checked ) {
					continue;
				}
				const group = field.name && fields.filter( ( x ) => x.name === field.name ).length > 1;
				if ( group || 'radio' === field.type ) {
					const set = field.closest( 'fieldset' );
					add( textOf( set && set.querySelector( 'legend' ) ) || clean( field.name ), labelOf( field ) || field.value, field.name );
				} else {
					add( labelOf( field ), '✓', field.name );
				}
			} else if ( 'SELECT' === field.tagName ) {
				add( labelOf( field ), Array.from( field.selectedOptions ).filter( ( o ) => o.value ).map( ( o ) => clean( o.text ) ).join( ', ' ), field.name );
			} else {
				add( labelOf( field ), field.value.trim(), field.name );
			}
		}
		return entries;
	}

	const write = ( entries ) => entries.map( ( x ) => x.label + colon + ( x.value.includes( '\n' ) ? '\n' : ' ' ) + x.value ).join( '\n' );

	function send( form, source ) {
		if ( ! form.reportValidity() ) {
			return;
		}
		const entries = read( form );
		const phone = source.getAttribute( 'data-f2wp-whatsapp' );
		if ( phone ) {
			window.open( 'https://wa.me/' + phone + '?text=' + encodeURIComponent( write( entries ) ), '_blank', 'noopener' );
			return;
		}
		const subject = entries.find( ( x ) => /^(subject|objet|sujet)$/i.test( x.name ) );
		window.location.href = 'mailto:' + source.getAttribute( 'data-f2wp-email' ) +
			'?subject=' + encodeURIComponent( subject ? subject.value : document.title ) +
			'&body=' + encodeURIComponent( write( entries.filter( ( x ) => x !== subject ) ).replace( /\r?\n/g, '\r\n' ) );
	}

	document.addEventListener( 'submit', ( event ) => {
		const form = event.target;
		if ( ! form.matches( CHANNEL ) ) {
			return;
		}
		event.preventDefault();
		send( form, event.submitter && event.submitter.matches( CHANNEL ) ? event.submitter : form );
	} );

	// Second canal : un bouton type="button" du formulaire.
	document.addEventListener( 'click', ( event ) => {
		const button = event.target.closest( 'button' );
		if ( button && 'button' === button.type && button.form && button.matches( CHANNEL ) ) {
			send( button.form, button );
		}
	} );
}() );
`;
