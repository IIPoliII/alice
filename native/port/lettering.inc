// Menu lettering in the style of the painted main menu, for entries the
// original artwork does not have. Included by tr_image.c. The letters come from
// the player's own copy of the menu font: no artwork is shipped.
// Image names read ui/lettering/<style>/<text>.tga.
#define LETTERING "ui/lettering/"
#define LETTERING_WIDTH 512

typedef struct {
	const char *name;
	int height;
	float scale; // texels per font texel, reduced when the text is too wide
	float edge;  // lower is bolder
	float color[3];
} letteringStyle_t;

static const letteringStyle_t letteringStyles[] = {
	{ "steel/", 128, 6.6f, 0.2f, { 0.78f, 0.83f, 0.94f } },
	{ "glow/", 128, 6.6f, 0.2f, { 1.0f, 1.0f, 1.0f } },
	{ "title/", 128, 5.6f, 0.3f, { 0.199f, 0.043f, 0.043f } },
	{ "ink/", 64, 3.0f, 0.3f, { 0.199f, 0.043f, 0.043f } },
	{ "hover/", 64, 3.0f, 0.3f, { 0.07f, 0.47f, 0.50f } },
};

static float Lettering_Clamp( float v ) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// Three box passes along each axis are close to a Gaussian.
static void Lettering_Blur( const float *from, float *to, float *line, int width, int height, int radius ) {
	int pass, i, j, k;

	memcpy( to, from, width * height * sizeof( *to ) );
	for ( pass = 0; pass < 6; pass++ ) {
		const int vertical = pass & 1;
		const int count = vertical ? height : width, step = vertical ? width : 1;
		for ( i = 0; i < ( vertical ? width : height ); i++ ) {
			float *row = to + i * ( vertical ? 1 : width ), sum = 0;
			for ( j = 0; j < count; j++ ) line[j] = row[j * step];
			for ( k = 0; k < radius && k < count; k++ ) sum += line[k];
			for ( j = 0; j < count; j++ ) {
				if ( j + radius < count ) sum += line[j + radius];
				if ( j - radius - 1 >= 0 ) sum -= line[j - radius - 1];
				row[j * step] = sum / ( 2 * radius + 1 );
			}
		}
	}
}

static void Lettering_Cubic( float t, float *w ) {
	w[0] = ( -t + 2 * t * t - t * t * t ) / 2;
	w[1] = ( 2 - 5 * t * t + 3 * t * t * t ) / 2;
	w[2] = ( t + 4 * t * t - 3 * t * t * t ) / 2;
	w[3] = ( t * t * t - t * t ) / 2;
}

// Enlarge the font's glyphs into a centered line of text.
static void Lettering_Print( const char *text, const fontheader_t *font, const byte *atlas, int size,
	float *mask, int height, float scale ) {
	float width = 0, left;
	int   i, j, x, y;

	for ( i = 0; text[i]; i++ ) {
		const int glyph = font->indirection[(byte)text[i]];
		if ( glyph >= 0 ) width += font->locations[glyph].size[0] * size;
	}
	if ( width <= 0 ) return;
	scale = min( scale, ( LETTERING_WIDTH - 32 ) / width );
	left = ( LETTERING_WIDTH - width * scale ) / 2;
	for ( i = 0; text[i]; i++ ) {
		const int glyph = font->indirection[(byte)text[i]];
		const letterloc_t *loc;
		float top;
		if ( glyph < 0 ) continue;
		loc = &font->locations[glyph];
		// Accents and tails included, the letters span rows 4 to 17 of their 30.
		top = height / 2 - loc->size[1] * size * 0.35f * scale;
		for ( y = 0; y < height; y++ ) {
			const float v = ( y + 0.5f - top ) / scale;
			if ( v < 0 || v >= loc->size[1] * size ) continue;
			for ( x = max( 0, (int)left ); x < LETTERING_WIDTH; x++ ) {
				const float u = ( x + 0.5f - left ) / scale;
				float fx, fy, wx[4], wy[4], sum = 0;
				if ( u < 0 ) continue;
				if ( u >= loc->size[0] * size ) break;
				fx = loc->pos[0] * size + u - 0.5f;
				fy = loc->pos[1] * size + v - 0.5f;
				Lettering_Cubic( fx - floor( fx ), wx );
				Lettering_Cubic( fy - floor( fy ), wy );
				for ( j = 0; j < 16; j++ ) {
					const int ax = min( size - 1, max( 0, (int)floor( fx ) - 1 + j % 4 ) );
					const int ay = min( size - 1, max( 0, (int)floor( fy ) - 1 + j / 4 ) );
					sum += wx[j % 4] * wy[j / 4] * atlas[( ay * size + ax ) * 4 + 3] / 255.0f;
				}
				mask[y * LETTERING_WIDTH + x] = max( mask[y * LETTERING_WIDTH + x], sum );
			}
		}
		left += loc->size[0] * size * scale;
	}
}

static void Lettering_Shade( const letteringStyle_t *style, const float *mask, const float *near, const float *far, byte *out ) {
	const int w = LETTERING_WIDTH, h = style->height;
	unsigned  seed = 7;
	float     grain = 0;
	int       i, c;

	for ( i = 0; i < w * h; i++, out += 4 ) {
		const int   x = i % w, y = i / w;
		const float m = mask[i];
		float       color[3], alpha = m;

		VectorCopy( style->color, color );
		if ( !strcmp( style->name, "steel/" ) ) {
			// Worn metal lit from the upper left, with a dark engraved edge.
			float light = 0, shade;
			if ( x && y && x < w - 1 && y < h - 1 )
				light = near[i + w] - near[i - w] + near[i + 1] - near[i - 1];
			seed = seed * 1664525 + 1013904223;
			grain = grain * 0.8f + ( ( seed >> 16 ) / 65535.0f - 0.5f ) * 0.2f;
			shade = Lettering_Clamp( 0.84f + light * 1.3f + grain * 1.1f );
			for ( c = 0; c < 3; c++ ) color[c] = color[c] * shade * m + 0.07f * ( 1 - m );
			alpha = max( m, Lettering_Clamp( near[i] * 4.0f ) * 0.95f );
		} else if ( !strcmp( style->name, "glow/" ) ) {
			const float halo = Lettering_Clamp( near[i] * 1.5f ), air = Lettering_Clamp( far[i] * 1.6f );
			color[0] = Lettering_Clamp( m + halo * 0.45f + 0.15f );
			color[1] = Lettering_Clamp( m + halo * 0.65f + 0.3f );
			alpha = Lettering_Clamp( m + halo * 0.9f + air * 0.6f );
		}
		for ( c = 0; c < 3; c++ ) out[c] = Lettering_Clamp( color[c] ) * 255;
		out[3] = alpha * 255;
	}
}

static qboolean Lettering_Load( const char *name, byte **pic, int *width, int *height ) {
	const letteringStyle_t *style = NULL;
	const fontheader_t     *font;
	char   text[MAX_QPATH];
	byte   *atlas = NULL;
	float  *mask, *near, *far, *line;
	int    i, size, rows, pixels;
	qboolean alpha;

	if ( Q_stricmpn( name, LETTERING, strlen( LETTERING ) ) ) return qfalse;
	name += strlen( LETTERING );
	for ( i = 0; i < (int)( sizeof( letteringStyles ) / sizeof( letteringStyles[0] ) ); i++ ) {
		if ( !Q_stricmpn( name, letteringStyles[i].name, strlen( letteringStyles[i].name ) ) ) style = &letteringStyles[i];
	}
	font = R_LoadFont( "asrafel" );
	if ( !style || !font ) return qfalse;
	LoadTGA( "gfx/fonts/asrafel.tga", &atlas, &size, &rows, &alpha );
	if ( !atlas ) return qfalse;
	if ( size != rows ) {
		ri.Free( atlas );
		return qfalse;
	}

	// Image names lose their case: write a capital and small capitals.
	Q_strncpyz( text, name + strlen( style->name ), sizeof( text ) );
	text[max( 0, (int)strlen( text ) - 4 )] = 0;
	Q_strlwr( text );
	text[0] = toupper( text[0] );

	*width = LETTERING_WIDTH;
	*height = style->height;
	pixels = *width * *height;
	mask = ri.Malloc( ( pixels * 3 + LETTERING_WIDTH ) * sizeof( float ) );
	memset( mask, 0, pixels * sizeof( float ) );
	near = mask + pixels;
	far = near + pixels;
	line = far + pixels;
	Lettering_Print( text, font, atlas, size, mask, *height, style->scale );
	ri.Free( atlas );
	// Turn the enlarged antialiasing back into a crisp, slightly bolder edge.
	Lettering_Blur( mask, near, line, *width, *height, 1 );
	for ( i = 0; i < pixels; i++ ) mask[i] = Lettering_Clamp( ( near[i] - style->edge ) / 0.2f );
	Lettering_Blur( mask, near, line, *width, *height, 2 );
	Lettering_Blur( mask, far, line, *width, *height, 7 );
	*pic = ri.Malloc( pixels * 4 );
	Lettering_Shade( style, mask, near, far, *pic );
	ri.Free( mask );
	return qtrue;
}
