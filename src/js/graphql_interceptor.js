( function ( w, d ) {

'use strict';

if ( w.__twMediaDownloaderGraphQLInterceptorLoaded ) {
    return;
}
w.__twMediaDownloaderGraphQLInterceptorLoaded = true;

const
    TARGET_OPERATIONS = new Set( [
        'UserByScreenName',
        'UserByRestId',
        'UserTweets',
        'UserMedia',
        'SearchTimeline',
        'Likes',
        'Bookmarks',
        'TweetDetail',
        'TweetResultByRestId',
    ] ),
    REG_GRAPHQL_URL = /\/i\/api\/graphql\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_]+)/,
    REG_API_RESPONSE_URL = /\/i\/api\/(?:graphql|2)\//,
    REG_BUNDLE_URL = /https:\/\/abs\.twimg\.com\/responsive-web\/client-web[^"'\s]*\.js(?:\?[^"'\s]*)?/,
    MAX_SCAN_BUNDLES = 15;

let scanning_promise = null;

function safe_json_parse( text ) {
    if ( typeof text !== 'string' || ! text ) {
        return null;
    }
    try {
        return JSON.parse( text );
    }
    catch ( error ) {
        return null;
    }
}

function unwrap_user_result( user_res ) {
    if ( ! user_res || typeof user_res !== 'object' ) {
        return null;
    }
    if ( user_res.result && typeof user_res.result === 'object' ) {
        user_res = user_res.result;
    }
    if ( user_res.__typename === 'UserUnavailable' ) {
        return null;
    }
    const legacy = user_res.legacy || {};
    const core = user_res.core || {};
    const avatar = user_res.avatar || {};

    const id_str = user_res.rest_id || legacy.id_str || '';
    const screen_name = core.screen_name || legacy.screen_name || '';
    const name = core.name || legacy.name || '';
    const profile_image_url_https = avatar.image_url || legacy.profile_image_url_https || '';

    if ( ! id_str && ! screen_name ) {
        return null;
    }

    return {
        id_str : String( id_str || '' ),
        screen_name,
        name,
        profile_image_url_https,
    };
}

function normalize_card( card ) {
    if ( ! card || typeof card !== 'object' ) {
        return card;
    }
    const legacy = card.legacy || card;
    let binding_values = legacy.binding_values;

    if ( Array.isArray( binding_values ) ) {
        const mapped = {};
        for ( let i = 0; i < binding_values.length; i ++ ) {
            const entry = binding_values[ i ];
            if ( entry && entry.key ) {
                mapped[ entry.key ] = entry.value;
            }
        }
        binding_values = mapped;
    }

    return {
        name : legacy.name || card.name || '',
        url : legacy.url || card.url || '',
        binding_values : binding_values || {},
    };
}

function unwrap_tweet_result( obj ) {
    let cur = obj;
    for ( let depth = 0; depth < 4 && cur && typeof cur === 'object'; depth ++ ) {
        if ( cur.__typename === 'TweetWithVisibilityResults' && cur.tweet ) {
            cur = cur.tweet;
            continue;
        }
        if ( cur.result && typeof cur.result === 'object' && ( cur.result.rest_id || cur.result.legacy || cur.result.__typename ) ) {
            cur = cur.result;
            continue;
        }
        break;
    }
    return cur;
}

function normalize_graphql_tweet( raw_tweet ) {
    const tweet = unwrap_tweet_result( raw_tweet );
    if ( ! tweet || typeof tweet !== 'object' ) {
        return null;
    }
    if ( tweet.__typename === 'TweetTombstone' || tweet.__typename === 'TweetUnavailable' ) {
        return null;
    }

    const legacy = tweet.legacy;
    if ( ! legacy || typeof legacy !== 'object' ) {
        return null;
    }

    const id_str = String( tweet.rest_id || legacy.id_str || '' );
    if ( ! id_str ) {
        return null;
    }

    const user = unwrap_user_result( tweet.core && tweet.core.user_results ) ||
        unwrap_user_result( tweet.user_results ) ||
        ( legacy.user ? unwrap_user_result( { legacy : legacy.user, rest_id : legacy.user_id_str } ) : null ) ||
        {
            id_str : String( legacy.user_id_str || '' ),
            screen_name : '',
            name : '',
            profile_image_url_https : '',
        };

    const note_text = tweet.note_tweet &&
        tweet.note_tweet.note_tweet_results &&
        tweet.note_tweet.note_tweet_results.result &&
        tweet.note_tweet.note_tweet_results.result.text;

    const normalized = {
        id_str,
        created_at : legacy.created_at || '',
        full_text : note_text || legacy.full_text || legacy.text || '',
        entities : legacy.entities || {},
        extended_entities : legacy.extended_entities || undefined,
        card : tweet.card ? normalize_card( tweet.card ) : undefined,
        reply_count : legacy.reply_count,
        retweet_count : legacy.retweet_count,
        favorite_count : legacy.favorite_count,
        user_id_str : String( legacy.user_id_str || user.id_str || '' ),
        user,
    };

    if ( legacy.retweeted_status_result && legacy.retweeted_status_result.result ) {
        const rt = normalize_graphql_tweet( legacy.retweeted_status_result.result );
        if ( rt ) {
            normalized.retweeted_status = rt;
        }
    }
    else if ( legacy.retweeted_status ) {
        normalized.retweeted_status = legacy.retweeted_status;
    }

    if ( tweet.quoted_status_result && tweet.quoted_status_result.result ) {
        const qt = normalize_graphql_tweet( tweet.quoted_status_result.result );
        if ( qt ) {
            normalized.quoted_status = qt;
        }
    }
    else if ( legacy.quoted_status ) {
        normalized.quoted_status = legacy.quoted_status;
    }

    return normalized;
}

function collect_from_payload( root ) {
    const tweets = {};
    const users = {};
    let tweet_count = 0;
    let user_count = 0;

    function record_user( u ) {
        if ( ! u ) {
            return;
        }
        if ( u.id_str ) {
            users[ u.id_str ] = u;
        }
        if ( u.screen_name ) {
            users[ u.screen_name.toLowerCase() ] = u;
        }
        user_count ++;
    }

    function record_tweet( t ) {
        if ( ! t || ! t.id_str ) {
            return;
        }
        tweets[ t.id_str ] = t;
        tweet_count ++;
        if ( t.user ) {
            record_user( t.user );
        }
        if ( t.retweeted_status ) {
            record_tweet( t.retweeted_status );
        }
        if ( t.quoted_status ) {
            record_tweet( t.quoted_status );
        }
    }

    // Legacy v2 globalObjects compatibility if any endpoint returns it
    if ( root && root.globalObjects && typeof root.globalObjects === 'object' ) {
        const go_users = root.globalObjects.users || {};
        const go_tweets = root.globalObjects.tweets || {};
        Object.keys( go_users ).forEach( ( uid ) => {
            const u = unwrap_user_result( { rest_id : uid, legacy : go_users[ uid ] } );
            record_user( u );
        } );
        Object.keys( go_tweets ).forEach( ( tid ) => {
            const raw = Object.assign( {}, go_tweets[ tid ] );
            if ( ! raw.user && raw.user_id_str && go_users[ raw.user_id_str ] ) {
                raw.user = go_users[ raw.user_id_str ];
            }
            if ( raw.id_str ) {
                tweets[ raw.id_str ] = raw;
                tweet_count ++;
            }
        } );
    }

    const visited = new WeakSet();

    function walk( node, depth ) {
        if ( ! node || typeof node !== 'object' || depth > 35 ) {
            return;
        }
        if ( visited.has( node ) ) {
            return;
        }
        visited.add( node );

        if ( Array.isArray( node ) ) {
            for ( let i = 0; i < node.length; i ++ ) {
                walk( node[ i ], depth + 1 );
            }
            return;
        }

        if ( ( node.__typename === 'Tweet' || node.__typename === 'TweetWithVisibilityResults' || ( node.rest_id && node.legacy && typeof node.legacy.full_text === 'string' ) ) ) {
            const normalized = normalize_graphql_tweet( node );
            if ( normalized ) {
                record_tweet( normalized );
            }
        }

        if ( node.__typename === 'User' && ( node.rest_id || node.legacy || node.core ) ) {
            const normalized_user = unwrap_user_result( node );
            if ( normalized_user ) {
                record_user( normalized_user );
            }
        }

        const keys = Object.keys( node );
        for ( let i = 0; i < keys.length; i ++ ) {
            const val = node[ keys[ i ] ];
            if ( val && typeof val === 'object' ) {
                walk( val, depth + 1 );
            }
        }
    }

    walk( root, 0 );

    return { tweets, users, has_data : ( tweet_count > 0 || user_count > 0 ) };
}

function dispatch_graphql_data( payload ) {
    try {
        const collected = collect_from_payload( payload );
        if ( collected.has_data ) {
            w.dispatchEvent( new CustomEvent( 'twMediaDownloader:graphql_data', {
                detail : {
                    tweets : collected.tweets,
                    users : collected.users,
                },
            } ) );
        }
    }
    catch ( error ) {
    }
}

function extract_and_dispatch_meta( url_str, headers_obj, body_str ) {
    try {
        const match = String( url_str || '' ).match( REG_GRAPHQL_URL );
        if ( ! match ) {
            return;
        }
        const queryId = match[ 1 ];
        const operationName = match[ 2 ];

        let features = null;
        let fieldToggles = null;

        try {
            const url = new URL( url_str, w.location.origin );
            const f_param = url.searchParams.get( 'features' );
            const ft_param = url.searchParams.get( 'fieldToggles' );
            if ( f_param ) {
                features = safe_json_parse( f_param );
            }
            if ( ft_param ) {
                fieldToggles = safe_json_parse( ft_param );
            }
        }
        catch ( error ) {
        }

        if ( ( ! features || ! fieldToggles ) && typeof body_str === 'string' && body_str.trim().startsWith( '{' ) ) {
            const parsed_body = safe_json_parse( body_str );
            if ( parsed_body ) {
                if ( ! features && parsed_body.features && typeof parsed_body.features === 'object' ) {
                    features = parsed_body.features;
                }
                if ( ! fieldToggles && parsed_body.fieldToggles && typeof parsed_body.fieldToggles === 'object' ) {
                    fieldToggles = parsed_body.fieldToggles;
                }
            }
        }

        let authorization = null;
        if ( headers_obj && typeof headers_obj === 'object' ) {
            if ( typeof headers_obj.get === 'function' ) {
                authorization = headers_obj.get( 'authorization' ) || headers_obj.get( 'Authorization' );
            }
            else {
                const auth_key = Object.keys( headers_obj ).find( ( k ) => k.toLowerCase() === 'authorization' );
                if ( auth_key ) {
                    authorization = headers_obj[ auth_key ];
                }
            }
        }

        w.dispatchEvent( new CustomEvent( 'twMediaDownloader:graphql_meta', {
            detail : {
                operationName,
                queryId,
                features,
                fieldToggles,
                authorization,
            },
        } ) );
    }
    catch ( error ) {
    }
}

// Wrap window.fetch
const original_fetch = w.fetch;
if ( typeof original_fetch === 'function' ) {
    w.fetch = function ( input, init ) {
        let url_str = '';
        let headers_obj = null;
        let body_str = null;

        try {
            if ( typeof input === 'string' ) {
                url_str = input;
            }
            else if ( input && typeof input.url === 'string' ) {
                url_str = input.url;
                headers_obj = input.headers;
            }
            if ( init ) {
                if ( init.headers ) {
                    headers_obj = init.headers;
                }
                if ( typeof init.body === 'string' ) {
                    body_str = init.body;
                }
            }
            if ( REG_GRAPHQL_URL.test( url_str ) ) {
                extract_and_dispatch_meta( url_str, headers_obj, body_str );
            }
        }
        catch ( error ) {
        }

        const promise = original_fetch.apply( this, arguments );

        try {
            if ( REG_API_RESPONSE_URL.test( url_str ) ) {
                promise.then( ( response ) => {
                    if ( ! response || ! response.ok || typeof response.clone !== 'function' ) {
                        return;
                    }
                    response.clone().json().then( ( json ) => {
                        if ( json && typeof json === 'object' ) {
                            dispatch_graphql_data( json );
                        }
                    } ).catch( () => {} );
                } ).catch( () => {} );
            }
        }
        catch ( error ) {
        }

        return promise;
    };
}

// Wrap XMLHttpRequest
const OriginalXHR = w.XMLHttpRequest;
if ( OriginalXHR && OriginalXHR.prototype ) {
    const orig_open = OriginalXHR.prototype.open;
    const orig_set_header = OriginalXHR.prototype.setRequestHeader;
    const orig_send = OriginalXHR.prototype.send;

    OriginalXHR.prototype.open = function ( method, url ) {
        try {
            this.__twmd_url = typeof url === 'string' ? url : String( url || '' );
            this.__twmd_headers = {};
        }
        catch ( error ) {
        }
        return orig_open.apply( this, arguments );
    };

    OriginalXHR.prototype.setRequestHeader = function ( name, value ) {
        try {
            if ( this.__twmd_headers && name ) {
                this.__twmd_headers[ String( name ).toLowerCase() ] = String( value );
            }
        }
        catch ( error ) {
        }
        return orig_set_header.apply( this, arguments );
    };

    OriginalXHR.prototype.send = function ( body ) {
        try {
            const url_str = this.__twmd_url || '';
            if ( REG_GRAPHQL_URL.test( url_str ) ) {
                extract_and_dispatch_meta( url_str, this.__twmd_headers, typeof body === 'string' ? body : null );
            }
            if ( REG_API_RESPONSE_URL.test( url_str ) ) {
                this.addEventListener( 'load', function () {
                    try {
                        if ( this.status < 200 || this.status >= 300 ) {
                            return;
                        }
                        let json = null;
                        if ( this.responseType === 'json' && this.response ) {
                            json = this.response;
                        }
                        else if ( ( this.responseType === '' || this.responseType === 'text' ) && this.responseText ) {
                            json = safe_json_parse( this.responseText );
                        }
                        if ( json && typeof json === 'object' ) {
                            dispatch_graphql_data( json );
                        }
                    }
                    catch ( error ) {
                    }
                } );
            }
        }
        catch ( error ) {
        }
        return orig_send.apply( this, arguments );
    };
}

function get_candidate_bundle_urls() {
    const urls = new Set();

    try {
        const scripts = d.querySelectorAll( 'script[src]' );
        for ( let i = 0; i < scripts.length; i ++ ) {
            const src = scripts[ i ].src;
            if ( src && REG_BUNDLE_URL.test( src ) ) {
                urls.add( src );
            }
        }
    }
    catch ( error ) {
    }

    try {
        if ( w.performance && typeof w.performance.getEntriesByType === 'function' ) {
            const resources = w.performance.getEntriesByType( 'resource' );
            for ( let i = 0; i < resources.length; i ++ ) {
                const name = resources[ i ].name;
                if ( name && REG_BUNDLE_URL.test( name ) ) {
                    urls.add( name );
                }
            }
        }
    }
    catch ( error ) {
    }

    const sorted = Array.from( urls ).sort( ( a, b ) => {
        const score = ( u ) => {
            if ( /\/main\./.test( u ) ) return 0;
            if ( /\/api\./.test( u ) ) return 1;
            if ( /\/bundle\./.test( u ) ) return 2;
            return 3;
        };
        return score( a ) - score( b );
    } );

    return sorted.slice( 0, MAX_SCAN_BUNDLES );
}

function parse_operations_from_bundle( code_text ) {
    if ( typeof code_text !== 'string' || ! code_text ) {
        return;
    }

    // Pattern matches minified GraphQL definitions in X's client-web bundles:
    // {queryId:"...",operationName:"...",operationType:"query",metadata:{featureSwitches:[...],fieldToggles:[...]}}
    const reg_op = /queryId\s*:\s*["']([A-Za-z0-9_-]+)["']\s*,\s*operationName\s*:\s*["']([A-Za-z0-9_]+)["']/g;
    let match;

    while ( ( match = reg_op.exec( code_text ) ) !== null ) {
        const queryId = match[ 1 ];
        const operationName = match[ 2 ];

        if ( ! TARGET_OPERATIONS.has( operationName ) ) {
            continue;
        }

        const snippet = code_text.slice( match.index, match.index + 2500 );
        let features = null;
        let fieldToggles = null;

        const fs_match = snippet.match( /featureSwitches\s*:\s*\[([^\]]*)\]/ );
        if ( fs_match ) {
            const names = fs_match[ 1 ].match( /["']([^"']+)["']/g );
            if ( names ) {
                features = {};
                for ( let i = 0; i < names.length; i ++ ) {
                    const key = names[ i ].slice( 1, -1 );
                    features[ key ] = true;
                }
            }
        }

        const ft_match = snippet.match( /fieldToggles\s*:\s*\[([^\]]*)\]/ );
        if ( ft_match ) {
            const names = ft_match[ 1 ].match( /["']([^"']+)["']/g );
            if ( names ) {
                fieldToggles = {};
                for ( let i = 0; i < names.length; i ++ ) {
                    const key = names[ i ].slice( 1, -1 );
                    fieldToggles[ key ] = false;
                }
            }
        }

        w.dispatchEvent( new CustomEvent( 'twMediaDownloader:graphql_meta', {
            detail : {
                operationName,
                queryId,
                features,
                fieldToggles,
            },
        } ) );
    }
}

async function scan_bundles() {
    if ( scanning_promise ) {
        return scanning_promise;
    }

    scanning_promise = ( async () => {
        try {
            const urls = get_candidate_bundle_urls();
            const fetch_fn = typeof original_fetch === 'function' ? original_fetch : w.fetch;

            await Promise.all( urls.map( async ( url ) => {
                try {
                    const res = await fetch_fn.call( w, url, { credentials : 'omit' } );
                    if ( ! res || ! res.ok ) {
                        return;
                    }
                    const text = await res.text();
                    parse_operations_from_bundle( text );
                }
                catch ( error ) {
                }
            } ) );
        }
        finally {
            scanning_promise = null;
            w.dispatchEvent( new CustomEvent( 'twMediaDownloader:scan_bundles_done' ) );
        }
    } )();

    return scanning_promise;
}

w.addEventListener( 'twMediaDownloader:scan_bundles', () => {
    scan_bundles();
} );

} )( window, document );
