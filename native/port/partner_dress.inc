// The second player wears red. The dress is recolored from the player's own
// copy of Alice's textures: no artwork is shipped. Included by tr_image.c.
void R_LoadImage( const char *name, byte **pic, int *width, int *height, qboolean *hasAlpha );

#define PARTNER_DRESS "partner/"
static short partnerDress[MAX_SHADERS]; // Alice's shader -> its red version

// Only blue cloth changes: skin, hair, apron and blood keep their colors.
static void PartnerDress_Recolor( byte *pixel, int count ) {
	for ( ; count > 0; count--, pixel += 4 ) {
		const float r = pixel[0], g = pixel[1], b = pixel[2];
		const float blue = Lettering_Clamp( ( ( b - r ) / max( b, 1 ) - 0.18f ) / 0.22f );
		pixel[0] = r + ( min( 255.0f, b * 1.05f ) - r ) * blue;
		pixel[1] = g + ( r * 0.4f - g ) * blue;
		pixel[2] = b + ( r * 0.55f - b ) * blue;
	}
}

static qboolean PartnerDress_Load( const char *name, byte **pic, int *width, int *height, qboolean *hasAlpha ) {
	if ( Q_stricmpn( name, PARTNER_DRESS, strlen( PARTNER_DRESS ) ) ) return qfalse;
	R_LoadImage( name + strlen( PARTNER_DRESS ), pic, width, height, hasAlpha );
	if ( *pic ) PartnerDress_Recolor( *pic, *width * *height );
	return qtrue;
}

// Called as models load, so nothing is uploaded in the middle of a frame.
void R_RegisterPartnerDress( const shader_t *sh, qboolean mipmap, qboolean picmip ) {
	static const char *const cloth[] = { "models/alice/body", "models/alice/body2", "models/alice/r_arm" };
	int i, index = sh->index;

	partnerDress[index] = 0;
	for ( i = 0; i < (int)( sizeof( cloth ) / sizeof( cloth[0] ) ); i++ ) {
		const shader_t *red;
		if ( Q_stricmp( sh->name, cloth[i] ) ) continue;
		red = R_FindShader( va( PARTNER_DRESS "%s.tga", cloth[i] ), LIGHTMAP_NONE, mipmap, picmip, qtrue );
		if ( !red->defaultShader ) partnerDress[index] = red->index;
	}
}

shader_t *R_PartnerDress( const trRefEntity_t *ent, shader_t *sh ) {
	return ( ent->e.renderfx2 & RF2_PARTNER ) && partnerDress[sh->index] ? tr.shaders[partnerDress[sh->index]] : sh;
}
