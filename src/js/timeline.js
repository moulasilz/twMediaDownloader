( () => {
'use strict';

const
    MODULE_NAME = 'TwitterTimeline',
    
    context_global = ( typeof global != 'undefined' ) ? global : ( typeof window != 'undefined' ) ? window : this; // 注: Firefox WebExtension の content_scripts 内では this !== window

( ( exports ) => {
const
    VERSION = '0.2.0',
    
    DEFAULT_DEBUG_MODE = false,
    DEFAULT_SCRIPT_NAME = MODULE_NAME,
    
    ENABLE_EXTERNAL_DECIMAL_LIBRARY = true, // BigInt 取り扱い用に外部 Decimalライブラリを使用するかどうかを設定
    
    self = undefined,
    
    IS_WEB_EXTENSION = ( () => {
        return context_global.is_web_extension || context_global.is_chrome_extension;
    } )(),
    
    user_agent = ( typeof navigator != 'undefined' && navigator.userAgent ) ? navigator.userAgent.toLowerCase() : '',
    IS_FIREFOX = ( 0 <= user_agent.indexOf( 'firefox' ) ),
    
    XMLHttpRequest = ( typeof content != 'undefined' && typeof content.XMLHttpRequest == 'function' ) ? content.XMLHttpRequest : context_global.XMLHttpRequest,
    fetch = ( typeof content != 'undefined' && typeof content.fetch == 'function' ) ? content.fetch : context_global.fetch,
    
    format_date = ( date, format, is_utc ) => {
        if ( ! format ) {
            format = 'YYYY-MM-DD hh:mm:ss.SSS';
        }
        
        let msec = ( '00' + ( ( is_utc ) ? date.getUTCMilliseconds() : date.getMilliseconds() ) ).slice( -3 ),
            msec_index = 0;
        
        if ( is_utc ) {
            format = format
                .replace( /YYYY/g, date.getUTCFullYear() )
                .replace( /MM/g, ( '0' + ( 1 + date.getUTCMonth() ) ).slice( -2 ) )
                .replace( /DD/g, ( '0' + date.getUTCDate() ).slice( -2 ) )
                .replace( /hh/g, ( '0' + date.getUTCHours() ).slice( -2 ) )
                .replace( /mm/g, ( '0' + date.getUTCMinutes() ).slice( -2 ) )
                .replace( /ss/g, ( '0' + date.getUTCSeconds() ).slice( -2 ) )
                .replace( /S/g, ( all ) => {
                    return msec.charAt( msec_index ++ );
                } );
        }
        else {
            format = format
                .replace( /YYYY/g, date.getFullYear() )
                .replace( /MM/g, ( '0' + ( 1 + date.getMonth() ) ).slice( -2 ) )
                .replace( /DD/g, ( '0' + date.getDate() ).slice( -2 ) )
                .replace( /hh/g, ( '0' + date.getHours() ).slice( -2 ) )
                .replace( /mm/g, ( '0' + date.getMinutes() ).slice( -2 ) )
                .replace( /ss/g, ( '0' + date.getSeconds() ).slice( -2 ) )
                .replace( /S/g, ( all ) => {
                    return msec.charAt( msec_index ++ );
                } );
        }
        
        return format;
    }, // end of format_date()
    
    get_gmt_datetime = ( time, is_msec ) => {
        let date = new Date( ( is_msec ) ? time : 1000 * time );
        
        return format_date( date, 'YYYY-MM-DD_hh:mm:ss_GMT', true );
    }, // end of get_gmt_datetime()
    
    get_log_timestamp = () => format_date( new Date() ),
    
    log_debug = ( ... args ) => {
        if ( ! exports.debug_mode ) {
            return;
        }
        console.debug( '%c' + '[' + exports.logged_script_name + '] ' + get_log_timestamp(), 'color: gray;', ... args );
    },
    
    log = ( ... args ) => {
        console.log( '%c' + '[' + exports.logged_script_name + '] ' + get_log_timestamp(), 'color: teal;', ... args );
    },
    
    log_info = ( ... args ) => {
        console.info( '%c' + '[' + exports.logged_script_name + '] ' + get_log_timestamp(), 'color: darkslateblue;', ... args );
    },
    
    log_error = ( ... args ) => {
        console.error( '%c' + '[' + exports.logged_script_name + '] ' + get_log_timestamp(), 'color: purple;', ... args );
    },
    
    exit_for_unsupported = ( message = 'This library does not work in current environment.' ) => {
        log_error( exit_for_unsupported );
        throw new Error( message );
    },
    
    browser = ( () => {
        const
            b = ( context_global.browser && context_global.browser.runtime ) ? context_global.browser : context_global.chrome;
        
        if ( IS_WEB_EXTENSION && ( ( ! b ) || ( ! b.runtime ) ) ) {
            exit_for_unsupported();
        }
        
        return b;
    } )(),
    
    Decimal = ( () => {
        if ( ENABLE_EXTERNAL_DECIMAL_LIBRARY && context_global.Decimal ) {
            return context_global.Decimal;
        }
        
        if ( typeof BigInt == 'undefined' ) {
            exit_for_unsupported();
        }
        
        const
            Decimal = class {
                constructor( number ) {
                    this.bignum = this._floor( number );
                }
                
                add( n ) {
                    return new Decimal( this.bignum + this._floor( n ) );
                }
                
                sub( n ) {
                    return new Decimal( this.bignum - this._floor( n ) );
                }
                
                mul( n ) {
                    return new Decimal( this.bignum * this._floor( n ) );
                }
                
                div( n ) {
                    return new Decimal( this.bignum / this._floor( n ) );
                }
                
                mod( n ) {
                    return new Decimal( this.bignum % this._floor( n ) );
                }
                
                pow( n ) {
                    return new Decimal( this.bignum ** this._floor( n ) );
                }
                
                cmp( n ) {
                    n = this._floor( n );
                    
                    if ( this.bignum < n ) {
                        return -1;
                    }
                    else if ( this.bignum == n ) {
                        return 0;
                    }
                    else {
                        return 1;
                    }
                }
                
                floor() {
                    return this;
                }
                
                _floor( n ) {
                    try {
                        return BigInt( n );
                    }
                    catch ( error ) {
                        return BigInt( Math.floor( n ) );
                    }
                }
                
                toString() {
                    return this.bignum.toString.apply( this.bignum, arguments );
                }
            };
        
        Object.assign( Decimal, {
            add : ( n, e ) => new Decimal( n ).add( e ),
            sub : ( n, e ) => new Decimal( n ).sub( e ),
            mul : ( n, e ) => new Decimal( n ).mul( e ),
            div : ( n, e ) => new Decimal( n ).div( e ),
            mod : ( n, e ) => new Decimal( n ).mod( e ),
            pow : ( n, e ) => new Decimal( n ).pow( e ),
            cmp : ( n, e ) => new Decimal( n ).cmp( e ),
        } );
        
        return Decimal;
    } )(),
    
    ID_INC_PER_MSEC = Decimal.pow( 2, 22 ),
    TWEPOCH_OFFSET_MSEC = 1288834974657,
    ID_THRESHOLD = '300000000000000',
    
    LIKE_ID_INC_PER_MSEC = Decimal.pow( 2, 20 ),
    BOOKMARK_ID_INC_PER_MSEC = Decimal.pow( 2, 18 ),
    
    convert_utc_msec_to_tweet_id = ( utc_msec ) => {
        if ( ! utc_msec ) {
            utc_msec = Date.now();
        }
        let bignum_tweet_id = new Decimal( utc_msec ).sub( TWEPOCH_OFFSET_MSEC ).mul( ID_INC_PER_MSEC );
        
        if ( bignum_tweet_id.cmp( ID_THRESHOLD ) < 0 ) {
            return ID_THRESHOLD;
        }
        
        return bignum_tweet_id.toString();
    },
    
    convert_tweet_id_to_utc_msec = ( tweet_id ) => {
        if ( ! tweet_id ) {
            return Date.now();
        }
        let bignum_tweet_id = new Decimal( tweet_id );
        
        if ( bignum_tweet_id.cmp( ID_THRESHOLD ) < 0 ) {
            bignum_tweet_id = new Decimal( ID_THRESHOLD );
        }
        
        return parseInt( bignum_tweet_id.div( ID_INC_PER_MSEC ).floor().add( TWEPOCH_OFFSET_MSEC ), 10 );
    },
    
    convert_like_id_to_utc_msec = ( like_id ) => {
        if ( ! like_id ) {
            return Date.now();
        }
        return parseInt( Decimal.div( like_id, LIKE_ID_INC_PER_MSEC ).floor().toString(), 10 );
    },
    
    convert_like_id_to_date = ( like_id ) => new Date( convert_like_id_to_utc_msec( like_id ) ),
    
    convert_bookmark_id_to_utc_msec = ( bookmark_id ) => {
        if ( ! bookmark_id ) {
            return Date.now();
        }
        return parseInt( Decimal.div( bookmark_id, BOOKMARK_ID_INC_PER_MSEC ).floor().toString(), 10 );
    },
    
    convert_bookmark_id_to_date = ( bookmark_id ) => new Date( convert_bookmark_id_to_utc_msec( bookmark_id ) ),
    
    wait = async ( wait_msec ) => {
        if ( wait_msec <= 0 ) {
            wait_msec = 1;
        }
        await new Promise( ( resolve ) => {
            setTimeout( () => {
                resolve();
            }, wait_msec );
        } ).catch( () => null );
    },
    
    TIMELINE_TYPE = {
        unknown : null,
        user : 'user',
        media : 'media',
        search : 'search',
        notifications : 'notifications',
        likes : 'likes',
        likes_legacy : 'likes_legacy',
        bookmarks : 'bookmarks',
    },
    
    API_TYPE_IN_USE = {
        same_as_timeline_type : null,
        search : TIMELINE_TYPE.search,
    },
    
    TIMELINE_STATUS = {
        unknown : null,
        init : 'init',
        search : 'search',
        end : 'end',
        stop : 'stop',
        error : 'error',
    },
    
    REACTION_TYPE = {
        unknown : null,
        none : 'none',
        retweet : 'retweet',
        like : 'like',
        bookmark : 'bookmark',
        mention : 'mention',
        reply : 'reply',
        quote : 'quote',
        follow : 'follow',
        message : 'message',
        other_notice : 'other_notice',
    },
    
    MEDIA_TYPE = {
        unknown : null,
        nomedia : 'nomedia',
        image : 'image',
        gif : 'gif',
        video : 'video',
    },
    
    DEFAULT_GRAPHQL_FEATURES = {
        rweb_tipjar_consumption_enabled : true,
        responsive_web_graphql_exclude_directive_enabled : true,
        verified_phone_label_enabled : false,
        creator_subscriptions_tweet_preview_api_enabled : true,
        responsive_web_graphql_timeline_navigation_enabled : true,
        responsive_web_graphql_skip_user_profile_image_extensions_enabled : false,
        communities_web_enable_tweet_community_results_fetch : true,
        c9s_tweet_anatomy_moderator_badge_enabled : true,
        articles_preview_enabled : true,
        responsive_web_edit_tweet_api_enabled : true,
        graphql_is_translatable_rweb_tweet_is_translatable_enabled : true,
        view_counts_everywhere_api_enabled : true,
        longform_notetweets_consumption_enabled : true,
        responsive_web_twitter_article_tweet_consumption_enabled : true,
        tweet_awards_web_tipping_enabled : false,
        creator_subscriptions_quote_tweet_preview_enabled : false,
        freedom_of_speech_not_reach_fetch_enabled : true,
        standardized_nudges_misinfo : true,
        tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled : true,
        rweb_video_timestamps_enabled : true,
        longform_notetweets_rich_text_read_enabled : true,
        longform_notetweets_inline_media_enabled : true,
        responsive_web_enhance_cards_enabled : false,
        hidden_profile_subscriptions_enabled : true,
        subscriptions_verification_info_is_identity_verified_enabled : true,
        subscriptions_verification_info_verified_match_results_enabled : true,
        highlights_tweets_tab_ui_enabled : true,
        responsive_web_twitter_article_notes_tab_enabled : true,
        subscriptions_feature_can_gift_premium : true,
        profile_label_improvements_pcf_label_in_post_enabled : false,
        rweb_lists_timeline_redesign_enabled : true,
        responsive_web_media_download_video_enabled : false,
        premium_content_api_read_enabled : false,
        responsive_web_grok_analyze_button_fetch_trends_enabled : false,
        responsive_web_grok_analyze_post_followups_enabled : false,
        responsive_web_jetfuel_frame : false,
        responsive_web_grok_share_attachment_enabled : false,
        responsive_web_grok_analysis_button_from_backend : false,
        responsive_web_grok_show_grok_translated_post : false,
        responsive_web_grok_image_annotation_enabled : false,
    },
    
    DEFAULT_GRAPHQL_QUERY_IDS = {
        UserByScreenName : 'xmU6X_CKVnQ5lSrCbAmJsg',
        UserByRestId : 'GazOglcBvgLBe3yEQtjAEA',
        UserTweets : 'E3opETHurmVJflFsUBVuUQ',
        UserMedia : 'dexO_2tohK86JDXXdkXXXQ',
        SearchTimeline : 'nK1dw4oV3k4w5TdtcAdSww',
        Likes : 'aeJwZZ33555-393_97_11w',
        Bookmarks : 'Ds7q69_S43T8J0P-78z22g',
        TweetDetail : 'nBS-WpgA6ZG0CyNHD517JQ',
        TweetResultByRestId : '0hWvDhmW8YQ-S_ib3azIrw',
    },
    
    unwrap_user_result = ( user_res ) => {
        if ( ! user_res || typeof user_res !== 'object' ) {
            return null;
        }
        if ( user_res.result && typeof user_res.result === 'object' ) {
            user_res = user_res.result;
        }
        if ( user_res.__typename === 'UserUnavailable' ) {
            return null;
        }
        const
            legacy = user_res.legacy || {},
            core = user_res.core || {},
            avatar = user_res.avatar || {},
            id_str = user_res.rest_id || legacy.id_str || '',
            screen_name = core.screen_name || legacy.screen_name || '',
            name = core.name || legacy.name || '',
            profile_image_url_https = avatar.image_url || legacy.profile_image_url_https || '';
        
        if ( ! id_str && ! screen_name ) {
            return null;
        }
        
        return {
            id_str : String( id_str || '' ),
            screen_name,
            name,
            profile_image_url_https,
        };
    },
    
    unwrap_tweet_result = ( obj ) => {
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
    },
    
    normalize_card = ( card ) => {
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
    },
    
    normalize_graphql_tweet = ( raw_tweet ) => {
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
        
        const
            user = unwrap_user_result( tweet.core && tweet.core.user_results ) ||
                unwrap_user_result( tweet.user_results ) ||
                ( legacy.user ? unwrap_user_result( { legacy : legacy.user, rest_id : legacy.user_id_str } ) : null ) ||
                {
                    id_str : String( legacy.user_id_str || '' ),
                    screen_name : '',
                    name : '',
                    profile_image_url_https : '',
                },
            note_text = tweet.note_tweet &&
                tweet.note_tweet.note_tweet_results &&
                tweet.note_tweet.note_tweet_results.result &&
                tweet.note_tweet.note_tweet_results.result.text,
            normalized = {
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
    },
    
    get_syndication_token = ( tweet_id ) => {
        try {
            const token = ( ( Number( tweet_id ) / 1e15 ) * Math.PI ).toString( 36 ).replace( /(0+|\.)/g, '' );
            return token || '0';
        }
        catch ( error ) {
            return '0';
        }
    },
    
    normalize_syndication_tweet = ( syn_json ) => {
        if ( ! syn_json || typeof syn_json !== 'object' || ! syn_json.id_str ) {
            return null;
        }
        
        const
            user = syn_json.user || {},
            media_list = [];
        
        if ( Array.isArray( syn_json.mediaDetails ) && 0 < syn_json.mediaDetails.length ) {
            syn_json.mediaDetails.forEach( ( item ) => {
                if ( ! item || typeof item !== 'object' ) {
                    return;
                }
                const media_item = {
                    type : item.type || 'photo',
                    media_url_https : item.media_url_https || '',
                    features : { orig : {} },
                };
                if ( item.video_info ) {
                    media_item.video_info = item.video_info;
                }
                media_list.push( media_item );
            } );
        }
        else {
            if ( Array.isArray( syn_json.photos ) ) {
                syn_json.photos.forEach( ( photo ) => {
                    if ( photo && photo.url ) {
                        media_list.push( {
                            type : 'photo',
                            media_url_https : photo.url,
                            features : { orig : {} },
                        } );
                    }
                } );
            }
            if ( syn_json.video && Array.isArray( syn_json.video.variants ) ) {
                const variants = syn_json.video.variants
                    .filter( v => v && v.src )
                    .map( ( v, idx, arr ) => ( {
                        content_type : v.type || 'video/mp4',
                        url : v.src,
                        bitrate : typeof v.bitrate === 'number' ? v.bitrate : ( v.type === 'video/mp4' ? ( arr.length - idx ) * 100000 : 0 ),
                    } ) );
                if ( 0 < variants.length ) {
                    media_list.push( {
                        type : syn_json.video.contentType === 'gif' ? 'animated_gif' : 'video',
                        media_url_https : syn_json.video.poster || '',
                        video_info : { variants },
                    } );
                }
            }
        }
        
        const normalized = {
            id_str : String( syn_json.id_str ),
            created_at : syn_json.created_at || '',
            full_text : syn_json.text || '',
            entities : Object.assign( {}, syn_json.entities || {}, media_list.length ? { media : media_list } : {} ),
            extended_entities : media_list.length ? { media : media_list } : undefined,
            card : syn_json.card ? normalize_card( syn_json.card ) : undefined,
            reply_count : syn_json.conversation_count,
            retweet_count : syn_json.retweet_count,
            favorite_count : syn_json.favorite_count,
            user_id_str : String( user.id_str || '' ),
            user : {
                id_str : String( user.id_str || '' ),
                screen_name : user.screen_name || '',
                name : user.name || '',
                profile_image_url_https : user.profile_image_url_https || '',
            },
        };
        
        if ( syn_json.quoted_tweet ) {
            const qt = normalize_syndication_tweet( syn_json.quoted_tweet );
            if ( qt ) {
                normalized.quoted_status = qt;
            }
        }
        
        return normalized;
    },
    
    parse_graphql_timeline = ( json, path_finder ) => {
        if ( ! json || typeof json !== 'object' ) {
            return null;
        }
        
        let instructions = null;
        if ( typeof path_finder === 'function' ) {
            instructions = path_finder( json );
        }
        
        if ( ! Array.isArray( instructions ) ) {
            const data = json.data || {};
            instructions =
                ( data.user && data.user.result && data.user.result.timeline_v2 && data.user.result.timeline_v2.timeline && data.user.result.timeline_v2.timeline.instructions ) ||
                ( data.user && data.user.result && data.user.result.timeline && data.user.result.timeline.timeline && data.user.result.timeline.timeline.instructions ) ||
                ( data.search_by_raw_query && data.search_by_raw_query.search_timeline && data.search_by_raw_query.search_timeline.timeline && data.search_by_raw_query.search_timeline.timeline.instructions ) ||
                ( data.bookmark_timeline_v2 && data.bookmark_timeline_v2.timeline && data.bookmark_timeline_v2.timeline.instructions ) ||
                ( data.bookmark_timeline && data.bookmark_timeline.timeline && data.bookmark_timeline.timeline.instructions ) ||
                ( data.threaded_conversation_with_injections_v2 && data.threaded_conversation_with_injections_v2.instructions ) ||
                null;
        }
        
        if ( ! Array.isArray( instructions ) ) {
            return null;
        }
        
        const
            tweets = [],
            seen_ids = new Set(),
            cursor_info = {},
            
            record_cursor_entry = ( entry ) => {
                if ( ! entry || typeof entry !== 'object' ) {
                    return false;
                }
                const
                    entry_id = String( entry.entryId || '' ),
                    content = entry.content || {},
                    cursor_type = content.cursorType || ( /^cursor-(top|bottom)-/i.test( entry_id ) ? RegExp.$1 : '' );
                
                if ( ! cursor_type ) {
                    return false;
                }
                const key = cursor_type.toLowerCase();
                if ( key !== 'top' && key !== 'bottom' ) {
                    return false;
                }
                const value = content.value || ( content.operation && content.operation.cursor && content.operation.cursor.value ) || '';
                if ( ! value ) {
                    return false;
                }
                cursor_info[ key ] = {
                    id : entry.sortIndex || '',
                    value,
                    cursor : { value },
                };
                return true;
            },
            
            collect_tweet_from_item_content = ( item_content, sort_index, entry ) => {
                if ( ! item_content || ! item_content.tweet_results ) {
                    return;
                }
                const normalized = normalize_graphql_tweet( item_content.tweet_results.result );
                if ( ! normalized || seen_ids.has( normalized.id_str ) ) {
                    return;
                }
                seen_ids.add( normalized.id_str );
                tweets.push( {
                    tweet_status : normalized,
                    sort_index : sort_index || entry && entry.sortIndex || '',
                    entry : entry || null,
                } );
            },
            
            process_entry = ( entry ) => {
                if ( ! entry || typeof entry !== 'object' ) {
                    return;
                }
                if ( record_cursor_entry( entry ) ) {
                    return;
                }
                const content = entry.content || {};
                if ( content.itemContent ) {
                    collect_tweet_from_item_content( content.itemContent, entry.sortIndex, entry );
                }
                if ( Array.isArray( content.items ) ) {
                    content.items.forEach( ( sub ) => {
                        if ( sub && sub.item && sub.item.itemContent ) {
                            collect_tweet_from_item_content( sub.item.itemContent, entry.sortIndex, entry );
                        }
                    } );
                }
            };
        
        instructions.forEach( ( instruction ) => {
            if ( ! instruction || typeof instruction !== 'object' ) {
                return;
            }
            if ( Array.isArray( instruction.entries ) ) {
                instruction.entries.forEach( process_entry );
            }
            if ( Array.isArray( instruction.moduleItems ) ) {
                instruction.moduleItems.forEach( ( sub ) => {
                    if ( sub && sub.item && sub.item.itemContent ) {
                        collect_tweet_from_item_content( sub.item.itemContent, '', sub );
                    }
                } );
            }
            if ( instruction.entry ) {
                process_entry( instruction.entry );
            }
        } );
        
        return {
            tweets,
            cursor_info,
        };
    },
    
    TWITTER_API = new class {
        constructor() {
            const
                self = this;
            
            Object.assign( self, {
                API_AUTHORIZATION_BEARER : 'AAAAAAAAAAAAAAAAAAAAAF7aAAAAAAAASCiRjWvh7R5wxaKkFp7MM%2BhYBqM%3DbQ0JPmjU9F6ZoMhDfI4uTNAaQuTDm2uO9x3WFVr2xBZ2nhjdP0',
                API2_AUTHORIZATION_BEARER : 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
                
                TWITTER_API_DELAY_SHORT : 1500,
                TWITTER_API_DELAY_LONG : 2500,
                TWITTER_API_DELAY_VERY_LONG : 5000,
            } );
            
            Object.assign( self, {
                API_DEFINITIONS : {
                    [ TIMELINE_TYPE.user ] : {
                        operation : 'UserTweets',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_SHORT,
                        max_retry : 2,
                    },
                    
                    [ TIMELINE_TYPE.media ] : {
                        operation : 'UserMedia',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_LONG,
                        max_retry : 2,
                    },
                    
                    [ TIMELINE_TYPE.search ] : {
                        operation : 'SearchTimeline',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_SHORT,
                        max_retry : 2,
                        max_retry_if_empty_result : 3,
                    },
                    
                    [ TIMELINE_TYPE.notifications ] : {
                        url_template : '/i/api/2/notifications/mentions.json?include_profile_interstitial_type=1&include_blocking=1&include_blocked_by=1&include_followed_by=1&include_want_retweets=1&include_mute_edge=1&include_can_dm=1&include_can_media_tag=1&include_ext_is_blue_verified=1&include_ext_verified_type=1&include_ext_profile_image_shape=1&skip_status=1&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_ext_limited_action_results=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&include_entities=true&include_user_entities=true&include_ext_media_color=true&include_ext_media_availability=true&include_ext_sensitive_media_warning=true&include_ext_trusted_friends_metadata=true&send_error_codes=true&simple_quoted_tweet=true&count=#COUNT#&ext=mediaStats%2ChighlightedLabel',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_LONG,
                        max_retry : 2,
                    },
                    
                    [ TIMELINE_TYPE.likes_legacy ] : {
                        operation : 'Likes',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_LONG,
                        max_retry : 2,
                    },
                    
                    [ TIMELINE_TYPE.likes ] : {
                        operation : 'Likes',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_LONG,
                        max_retry : 2,
                    },
                    
                    [ TIMELINE_TYPE.bookmarks ] : {
                        operation : 'Bookmarks',
                        tweet_number : { default : 20, limit : 40 },
                        min_delay_ms : self.TWITTER_API_DELAY_SHORT,
                        max_retry : 2,
                    },
                }
            } );
            
            Object.assign( self, {
                language : '',
                tweet_cache : new Map(),
                user_cache : new Map(),
                graphql_ops : {},
                captured_authorization : null,
                bundle_scan_promise : null,
                bundle_scan_done : false,
                api_called_infos : Object.keys( TIMELINE_TYPE ).reduce( ( api_called_infos, type ) => ( api_called_infos[ TIMELINE_TYPE[ type ] ] = { count : 0, last_time_msec : 0, last_error : null } ) && api_called_infos, {} ),
            } );
            
            self._init_interceptor_listeners();
            
            return self;
        } // end of constructor()
        
        _init_interceptor_listeners() {
            const self = this;
            if ( typeof context_global.addEventListener !== 'function' ) {
                return;
            }
            
            context_global.addEventListener( 'twMediaDownloader:graphql_data', ( event ) => {
                const detail = event && event.detail;
                if ( ! detail ) {
                    return;
                }
                if ( detail.tweets && typeof detail.tweets === 'object' ) {
                    Object.keys( detail.tweets ).forEach( ( id ) => {
                        self.tweet_cache.set( String( id ), detail.tweets[ id ] );
                    } );
                }
                if ( detail.users && typeof detail.users === 'object' ) {
                    Object.keys( detail.users ).forEach( ( key ) => {
                        const u = detail.users[ key ];
                        if ( u ) {
                            if ( u.id_str ) self.user_cache.set( String( u.id_str ), u );
                            if ( u.screen_name ) self.user_cache.set( u.screen_name.toLowerCase(), u );
                        }
                    } );
                }
            } );
            
            context_global.addEventListener( 'twMediaDownloader:graphql_meta', ( event ) => {
                const detail = event && event.detail;
                if ( ! detail || ! detail.operationName || ! detail.queryId ) {
                    return;
                }
                const existing = self.graphql_ops[ detail.operationName ] || {};
                self.graphql_ops[ detail.operationName ] = {
                    queryId : detail.queryId,
                    features : detail.features || existing.features || null,
                    fieldToggles : detail.fieldToggles || existing.fieldToggles || null,
                    fromLive : existing.fromLive || false,
                };
                if ( detail.authorization && /^Bearer\s+/i.test( detail.authorization ) ) {
                    self.captured_authorization = detail.authorization;
                }
            } );
        } // end of _init_interceptor_listeners()
        
        get_cached_tweet( tweet_id ) {
            return this.tweet_cache.get( String( tweet_id ) ) || null;
        }
        
        get_cached_user( key ) {
            if ( ! key ) {
                return null;
            }
            return this.user_cache.get( String( key ) ) || this.user_cache.get( String( key ).toLowerCase() ) || null;
        }
        
        get api_origin() {
            try {
                if ( typeof location !== 'undefined' && /^https:\/\/(?:mobile\.|pro\.)?x\.com$/i.test( location.origin ) ) {
                    return location.origin;
                }
            }
            catch ( error ) {
            }
            return 'https://x.com';
        }
        
        async ensure_graphql_op( operation_name ) {
            const self = this;
            if ( self.graphql_ops[ operation_name ] && self.graphql_ops[ operation_name ].queryId ) {
                return self.graphql_ops[ operation_name ];
            }
            
            if ( ! self.bundle_scan_done && typeof context_global.dispatchEvent === 'function' && typeof CustomEvent === 'function' ) {
                if ( ! self.bundle_scan_promise ) {
                    self.bundle_scan_promise = new Promise( ( resolve ) => {
                        let resolved = false;
                        const finish = () => {
                            if ( resolved ) return;
                            resolved = true;
                            self.bundle_scan_done = true;
                            self.bundle_scan_promise = null;
                            resolve();
                        };
                        context_global.addEventListener( 'twMediaDownloader:scan_bundles_done', finish, { once : true } );
                        setTimeout( finish, 5000 );
                        context_global.dispatchEvent( new CustomEvent( 'twMediaDownloader:scan_bundles' ) );
                    } );
                }
                await self.bundle_scan_promise;
            }
            
            if ( self.graphql_ops[ operation_name ] && self.graphql_ops[ operation_name ].queryId ) {
                return self.graphql_ops[ operation_name ];
            }
            
            if ( DEFAULT_GRAPHQL_QUERY_IDS[ operation_name ] ) {
                return {
                    queryId : DEFAULT_GRAPHQL_QUERY_IDS[ operation_name ],
                    features : null,
                    fieldToggles : null,
                };
            }
            
            return null;
        } // end of ensure_graphql_op()
        
        async fetch_graphql( operation_name, variables, extra_features, extra_field_toggles ) {
            const self = this;
            const op = await self.ensure_graphql_op( operation_name );
            
            if ( ! op || ! op.queryId ) {
                return {
                    ok : false,
                    error : 'GraphQL operation not found: ' + operation_name,
                };
            }
            
            const merged_features = Object.assign( {}, DEFAULT_GRAPHQL_FEATURES, op.features || {}, extra_features || {} );
            const merged_field_toggles = Object.assign( {}, op.fieldToggles || {}, extra_field_toggles || {} );
            
            const do_post = async () => {
                const post_url = `${self.api_origin}/i/api/graphql/${op.queryId}/${operation_name}`;
                const headers = Object.assign( {}, self.create_api_header( post_url ), {
                    'content-type' : 'application/json',
                } );
                const payload = {
                    variables : variables || {},
                    features : merged_features,
                    queryId : op.queryId,
                };
                if ( 0 < Object.keys( merged_field_toggles ).length ) {
                    payload.fieldToggles = merged_field_toggles;
                }
                return await self.fetch_same_origin_json( post_url, {
                    method : 'POST',
                    headers,
                    body : JSON.stringify( payload ),
                } );
            };
            
            if ( operation_name === 'SearchTimeline' ) {
                return await do_post();
            }
            
            const params = new URLSearchParams();
            params.set( 'variables', JSON.stringify( variables || {} ) );
            params.set( 'features', JSON.stringify( merged_features ) );
            if ( 0 < Object.keys( merged_field_toggles ).length ) {
                params.set( 'fieldToggles', JSON.stringify( merged_field_toggles ) );
            }
            
            const api_url = `${self.api_origin}/i/api/graphql/${op.queryId}/${operation_name}?${params.toString()}`;
            const res = await self.fetch_same_origin_json( api_url );
            
            if ( res && ( res.status === 404 || res.status === 405 ) ) {
                return await do_post();
            }
            return res;
        } // end of fetch_graphql()
        
        async fetch_same_origin_json( url, options ) {
            const self = this;
            
            if ( ! self.csrf_token ) {
                return {
                    ok : false,
                    status : 0,
                    error : 'Missing CSRF token (ct0 cookie) - please log in on x.com',
                };
            }
            
            const fetch_options = Object.assign( {
                method : 'GET',
                headers : self.create_api_header( url ),
                mode : 'cors',
                credentials : 'include',
            }, options || {} );
            
            try {
                const response = await fetch( url, fetch_options );
                const text = await response.text();
                let json = null;
                try {
                    json = text ? JSON.parse( text ) : null;
                }
                catch ( parse_error ) {
                    json = null;
                }
                
                if ( ! response.ok ) {
                    const err_msg = ( json && Array.isArray( json.errors ) && json.errors[ 0 ] && json.errors[ 0 ].message )
                        ? json.errors[ 0 ].message
                        : ( 'HTTP ' + response.status + ' ' + response.statusText );
                    return {
                        ok : false,
                        status : response.status,
                        error : err_msg,
                        json,
                    };
                }
                
                return {
                    ok : true,
                    status : response.status,
                    json,
                };
            }
            catch ( error ) {
                return {
                    ok : false,
                    status : 0,
                    error : ( error && error.message ) ? error.message : String( error ),
                };
            }
        } // end of fetch_same_origin_json()
        
        async fetch_user_timeline( user_id, screen_name, cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.user,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const variables = {
                userId : String( user_id ),
                count : Number( count ),
                includePromotedContent : false,
                withQuickPromoteEligibilityTweetFields : true,
                withVoice : true,
                withV2Timeline : true,
            };
            if ( cursor ) {
                variables.cursor = cursor;
            }
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_graphql( 'UserTweets', variables ) );
        } // end of fetch_user_timeline()
        
        async fetch_search_timeline( query, cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.search,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const variables = {
                rawQuery : String( query || '' ),
                count : Number( count ),
                querySource : 'typed_query',
                product : 'Latest',
            };
            if ( cursor ) {
                variables.cursor = cursor;
            }
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_graphql( 'SearchTimeline', variables ) );
        } // end of fetch_search_timeline()
        
        async fetch_notifications_timeline( cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.notifications,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const api_url = self.api_origin + api_def.url_template.replace( /#COUNT#/g, count ) + ( cursor ? '&cursor=' + encodeURIComponent( cursor ) : '' );
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_same_origin_json( api_url ) );
        } // end of fetch_notifications_timeline()
        
        async fetch_likes_legacy_timeline( user_id, screen_name, cursor, count ) {
            return await this.fetch_likes_timeline( user_id, cursor, count );
        } // end of fetch_likes_legacy_timeline()
        
        async fetch_likes_timeline( user_id, cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.likes,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const variables = {
                userId : String( user_id ),
                count : Number( count ),
                includePromotedContent : false,
                withClientEventToken : false,
                withBirdwatchNotes : false,
                withVoice : true,
                withV2Timeline : true,
            };
            if ( cursor ) {
                variables.cursor = cursor;
            }
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_graphql( 'Likes', variables ) );
        } // end of fetch_likes_timeline()
        
        async fetch_bookmarks_timeline( cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.bookmarks,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const variables = {
                count : Number( count ),
                includePromotedContent : false,
            };
            if ( cursor ) {
                variables.cursor = cursor;
            }
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_graphql( 'Bookmarks', variables ) );
        } // end of fetch_bookmarks_timeline()
        
        async fetch_media_timeline( user_id, cursor, count ) {
            const
                self = this,
                timeline_type = TIMELINE_TYPE.media,
                api_def = self.API_DEFINITIONS[ timeline_type ];
            
            if ( isNaN( count ) || ( count <= 0 ) || ( api_def.tweet_number.limit < count ) ) {
                count = api_def.tweet_number.default;
            }
            
            const variables = {
                userId : String( user_id ),
                count : Number( count ),
                includePromotedContent : false,
                withClientEventToken : false,
                withBirdwatchNotes : false,
                withVoice : true,
                withV2Timeline : true,
            };
            if ( cursor ) {
                variables.cursor = cursor;
            }
            
            return await self.fetch_timeline_common( timeline_type, () => self.fetch_graphql( 'UserMedia', variables ) );
        } // end of fetch_media_timeline()
        
        async fetch_timeline_common( timeline_type, requester_fn ) {
            const
                self = this,
                api_def = self.API_DEFINITIONS[ timeline_type ],
                api_called_info = self.api_called_infos[ timeline_type ];
            
            let wait_msec = self.get_remain_time_msec_until_next_call( timeline_type ),
                retry_number = 0,
                result = { error : 'Unknown error' };
            
            log_debug( 'fetch_timeline_common(): ', timeline_type );
            
            do {
                await wait( ( retry_number <= 0 ) ? wait_msec : ( self.TWITTER_API_DELAY_VERY_LONG * retry_number ) );
                
                api_called_info.count ++;
                api_called_info.last_time_msec = Date.now();
                api_called_info.last_error = null;
                
                result = await requester_fn();
                api_called_info.last_error = result && result.error ? result.error : null;
                
                if ( result && ! result.error && result.json ) {
                    break;
                }
                
                if ( result && ( result.status === 401 || result.status === 403 || result.status === 404 ) ) {
                    break;
                }
                
                retry_number ++;
            } while ( api_def.max_retry && ( retry_number <= api_def.max_retry ) );
            
            log_debug( 'fetched result:', result );
            
            return result && result.json ? result.json : null;
        } // end of fetch_timeline_common()
        
        async get_user_info( parameters ) {
            const
                self = this;
            
            log_debug( 'get_user_info() called:', parameters );
            
            parameters = parameters || {};
            
            let user_id = parameters.user_id,
                screen_name = parameters.screen_name;
            
            if ( ( ! user_id ) && ( ! screen_name ) ) {
                return null;
            }
            
            const cached = self.get_cached_user( user_id || screen_name );
            if ( cached && cached.id_str ) {
                return cached;
            }
            
            let result;
            if ( screen_name ) {
                result = await self.fetch_graphql( 'UserByScreenName', {
                    screen_name : String( screen_name ),
                    withSafetyModeUserFields : true,
                } );
            }
            else {
                result = await self.fetch_graphql( 'UserByRestId', {
                    userId : String( user_id ),
                    withSafetyModeUserFields : true,
                } );
            }
            
            const user_result = result && result.json && result.json.data && result.json.data.user && result.json.data.user.result;
            const normalized = unwrap_user_result( user_result );
            
            if ( normalized ) {
                if ( normalized.id_str ) self.user_cache.set( normalized.id_str, normalized );
                if ( normalized.screen_name ) self.user_cache.set( normalized.screen_name.toLowerCase(), normalized );
                return normalized;
            }
            
            log_error( 'get_user_info() error:', result );
            return null;
        } // end of get_user_info()
        
        async get_tweet_detail( tweet_id ) {
            const self = this;
            const id_str = String( tweet_id || '' );
            if ( ! id_str ) {
                return null;
            }
            
            const cached = self.get_cached_tweet( id_str );
            if ( cached ) {
                return cached;
            }
            
            // 1. Try TweetResultByRestId (same-origin GraphQL)
            if ( self.csrf_token ) {
                const res_rest = await self.fetch_graphql( 'TweetResultByRestId', {
                    tweetId : id_str,
                    withCommunity : false,
                    includePromotedContent : false,
                    withVoice : false,
                } );
                const raw_rest = res_rest && res_rest.json && res_rest.json.data && res_rest.json.data.tweetResult && res_rest.json.data.tweetResult.result;
                const norm_rest = normalize_graphql_tweet( raw_rest );
                if ( norm_rest ) {
                    self.tweet_cache.set( id_str, norm_rest );
                    return norm_rest;
                }
                
                // 2. Try TweetDetail (same-origin GraphQL)
                const res_detail = await self.fetch_graphql( 'TweetDetail', {
                    focalTweetId : id_str,
                    with_rux_injections : false,
                    rankingMode : 'Relevance',
                    includePromotedContent : true,
                    withCommunity : true,
                    withQuickPromoteEligibilityTweetFields : true,
                    withBirdwatchNotes : true,
                    withVoice : true,
                } );
                const parsed_detail = parse_graphql_timeline( res_detail && res_detail.json );
                if ( parsed_detail && Array.isArray( parsed_detail.tweets ) ) {
                    let found = null;
                    parsed_detail.tweets.forEach( ( item ) => {
                        if ( item && item.tweet_status && item.tweet_status.id_str ) {
                            self.tweet_cache.set( item.tweet_status.id_str, item.tweet_status );
                            if ( item.tweet_status.id_str === id_str ) {
                                found = item.tweet_status;
                            }
                        }
                    } );
                    if ( found ) {
                        return found;
                    }
                }
            }
            
            // 3. Fallback: public Syndication API
            const syn_url = `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent( id_str )}&lang=en&token=${encodeURIComponent( get_syndication_token( id_str ) )}`;
            const syn_result = await self.fetch_json( syn_url, {
                method : 'GET',
                headers : {},
                mode : 'cors',
                credentials : 'omit',
            } );
            if ( syn_result && syn_result.json ) {
                const norm_syn = normalize_syndication_tweet( syn_result.json );
                if ( norm_syn ) {
                    self.tweet_cache.set( id_str, norm_syn );
                    return norm_syn;
                }
            }
            
            return null;
        } // end of get_tweet_detail()
        
        async fetch_json( url, options ) {
            const
                self = this;
            
            const is_same_origin = ( () => {
                try {
                    return typeof location !== 'undefined' && new URL( url, location.href ).origin === location.origin;
                }
                catch ( error ) {
                    return false;
                }
            } )();
            
            options = Object.assign( {
                method : 'GET',
                headers : is_same_origin ? self.create_api_header( url ) : {},
                mode : 'cors',
                credentials : is_same_origin ? 'include' : 'omit',
            }, options || {} );
            
            let result;
            
            if ( IS_WEB_EXTENSION && browser && ( ! IS_FIREFOX ) && ( ! is_same_origin ) ) {
                result = await new Promise( ( resolve ) => {
                    browser.runtime.sendMessage( {
                        type : 'FETCH_JSON',
                        url : url,
                        options : options,
                    }, ( response ) => {
                        if ( browser.runtime.lastError || ! response ) {
                            resolve( { error : ( browser.runtime.lastError && browser.runtime.lastError.message ) || 'sendMessage failed' } );
                            return;
                        }
                        log_debug( 'FETCH_JSON => response', response );
                        resolve( response );
                    } );
                } );
            }
            else {
                result = await fetch( url, options )
                    .then( async ( response ) => {
                        const text = await response.text();
                        let json = null;
                        try {
                            json = text ? JSON.parse( text ) : null;
                        }
                        catch ( e ) {
                        }
                        if ( ! response.ok ) {
                            return { ok : false, status : response.status, error : 'HTTP ' + response.status + ' ' + response.statusText, json };
                        }
                        return { ok : true, status : response.status, json };
                    } )
                    .catch( ( error ) => {
                        return { ok : false, error : ( error && error.message ) ? error.message : String( error ) };
                    } );
            }
            
            if ( result && result.error ) {
                log_error( 'Error in fetch_json()', url, result.error );
            }
            
            return result || { error : 'Empty response' };
        } // end of fetch_json()
        
        create_api_header( api_url ) {
            const
                self = this,
                auth = self.captured_authorization || ( 'Bearer ' + self.API2_AUTHORIZATION_BEARER );
            
            return {
                'authorization' : auth,
                'x-csrf-token' : self.csrf_token || '',
                'x-twitter-active-user' : 'yes',
                'x-twitter-auth-type' : 'OAuth2Session',
                'x-twitter-client-language' : self.client_language || 'en',
            };
        } // end of create_api_header()
        
        get client_language() {
            const
                self = this;
            
            if ( ! self.language ) {
                try {
                    if ( typeof location !== 'undefined' && new URL( location.href ).hostname == 'tweetdeck.x.com' ) {
                        self.language = ( navigator.browserLanguage || navigator.language || navigator.userLanguage || 'en' ).substr( 0, 2 );
                    }
                    else if ( typeof document !== 'undefined' ) {
                        self.language = document.querySelector( 'html' ).getAttribute( 'lang' ) || 'en';
                    }
                }
                catch ( error ) {
                    self.language = 'en';
                }
            }
            
            return self.language || 'en';
        } // end of get client_language()
        
        get csrf_token() {
            let csrf_token = null;
            
            try {
                if ( typeof document !== 'undefined' && document.cookie ) {
                    const m = document.cookie.match( /(?:^|;\s*)ct0=([^;]+)/ );
                    if ( m ) {
                        csrf_token = m[ 1 ];
                    }
                }
            }
            catch ( error ) {
                csrf_token = null;
            }
            
            return csrf_token;
        } // end of get csrf_token()
        
        get_remain_time_msec_until_next_call( timeline_type ) {
            const
                called = this.api_called_infos[ timeline_type ] || { last_time_msec : 0 },
                def = this.API_DEFINITIONS[ timeline_type ] || {};
            
            let remain_time_msec = called.last_time_msec + ( def.min_delay_ms || this.TWITTER_API_DELAY_LONG ) - Date.now();
            
            return ( 0 < remain_time_msec ) ? remain_time_msec : 0;
        } // end of get_remain_time_msec_until_next_call()
        
        definition( timeline_type ) {
            return this.API_DEFINITIONS[ timeline_type ] || {};
        } // end of definition()
        
        called_info( timeline_type ) {
            return this.api_called_infos[ timeline_type ] || {};
        } // end of called_info()
    }, // end of TWITTER_API
    
    TIMELINE_TOOLBOX = new class {
        constructor() {
            return this;
        }
        
        async get_user_timeline_info( options ) {
            const
                self = this;
            
            log_debug( 'get_user_timeline_info() called', options );
            options = options || {};
            
            let user_id = options.user_id,
                screen_name = options.screen_name,
                cursor = options.cursor,
                count = options.count,
                json = await TWITTER_API.fetch_user_timeline( user_id, screen_name, cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_user_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.user ).last_error || 'fetch error',
                };
            }
            
            if ( Array.isArray( json.errors ) && json.errors.length && ! json.data ) {
                return { json, error : json.errors };
            }
            
            const parsed = parse_graphql_timeline( json );
            if ( ! parsed ) {
                return {
                    json,
                    error : ( json.errors ) || 'result JSON structure error',
                };
            }
            
            const tweet_info_list = parsed.tweets.map( item => self.get_tweet_info_from_tweet_status( item.tweet_status ) );
            
            return {
                json,
                timeline_info : {
                    cursor_info : parsed.cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_user_timeline_info()
        
        async get_search_timeline_info( query, options ) {
            const
                self = this;
            
            log_debug( 'get_search_timeline_info() called', query, options );
            options = options || {};
            
            let count = options.count,
                cursor = options.cursor,
                json = await TWITTER_API.fetch_search_timeline( query, cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_search_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.search ).last_error || 'fetch error',
                };
            }
            
            if ( Array.isArray( json.errors ) && json.errors.length && ! json.data ) {
                return { json, error : json.errors };
            }
            
            const parsed = parse_graphql_timeline( json );
            if ( ! parsed ) {
                return {
                    json,
                    error : ( json.errors ) || 'result JSON structure error',
                };
            }
            
            const tweet_info_list = parsed.tweets.map( item => self.get_tweet_info_from_tweet_status( item.tweet_status ) );
            
            return {
                json,
                timeline_info : {
                    cursor_info : parsed.cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_search_timeline_info()
        
        async get_notifications_timeline_info( options ) {
            const
                self = this;
            
            log_debug( 'get_notifications_timeline_info() called', options );
            options = options || {};
            
            let cursor = options.cursor,
                count = options.count,
                json = await TWITTER_API.fetch_notifications_timeline( cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_notifications_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.notifications ).last_error || 'fetch error',
                };
            }
            
            if ( ! json.globalObjects || ! json.timeline ) {
                return {
                    json,
                    error : json.errors || 'result JSON structure error',
                };
            }
            
            const
                tweet_status_map = json.globalObjects.tweets || {},
                user_map = json.globalObjects.users || {},
                instructions = ( json.timeline && json.timeline.instructions ) || [],
                cursor_info = {},
                tweet_info_list = [];
            
            let entries = [];
            instructions.forEach( ( inst ) => {
                if ( inst && inst.addEntries && Array.isArray( inst.addEntries.entries ) ) {
                    entries = entries.concat( inst.addEntries.entries );
                }
            } );
            
            entries.forEach( ( entry ) => {
                if ( ! entry || ! entry.entryId ) {
                    return;
                }
                if ( entry.entryId.match( /^cursor-(top|bottom)-/i ) ) {
                    const key = RegExp.$1.toLowerCase();
                    const c = entry.content && entry.content.operation && entry.content.operation.cursor;
                    if ( c && c.value ) {
                        cursor_info[ key ] = {
                            id : entry.sortIndex,
                            value : c.value,
                            cursor : c,
                        };
                    }
                    return;
                }
                const tweet_id = entry.content && entry.content.item && entry.content.item.content && entry.content.item.content.tweet && entry.content.item.content.tweet.id;
                if ( ! tweet_id ) {
                    return;
                }
                const tweet_status = tweet_status_map[ tweet_id ];
                if ( ! tweet_status ) {
                    return;
                }
                if ( ! tweet_status.user && tweet_status.user_id_str && user_map[ tweet_status.user_id_str ] ) {
                    tweet_status.user = user_map[ tweet_status.user_id_str ];
                }
                tweet_info_list.push( self.get_tweet_info_from_tweet_status( tweet_status ) );
            } );
            
            return {
                json,
                timeline_info : {
                    cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_notifications_timeline_info()
        
        async get_likes_legacy_timeline_info( options ) {
            return await this.get_likes_timeline_info( options );
        }
        
        async get_likes_timeline_info( options ) {
            const
                self = this;
            
            log_debug( 'get_likes_timeline_info() called', options );
            options = options || {};
            
            let user_id = options.user_id,
                cursor = options.cursor,
                count = options.count,
                json = await TWITTER_API.fetch_likes_timeline( user_id, cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_likes_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.likes ).last_error || 'fetch error',
                };
            }
            
            if ( Array.isArray( json.errors ) && json.errors.length && ! json.data ) {
                return { json, error : json.errors };
            }
            
            const parsed = parse_graphql_timeline( json );
            if ( ! parsed ) {
                return {
                    json,
                    error : json.errors || 'result JSON structure error',
                };
            }
            
            const tweet_info_list = parsed.tweets.map( ( item ) => {
                const
                    sort_id = item.sort_index || item.tweet_status.id_str,
                    date = item.sort_index ? convert_like_id_to_date( item.sort_index ) : new Date( Date.parse( item.tweet_status.created_at ) || Date.now() ),
                    datetime = format_date( date, 'YYYY/MM/DD hh:mm:ss' ),
                    timestamp_ms = date.getTime(),
                    reacted_info = self.get_tweet_info_from_tweet_status( item.tweet_status );
                
                reacted_info.type = REACTION_TYPE.like;
                
                return {
                    id : sort_id,
                    user_id,
                    timestamp_ms,
                    date,
                    datetime,
                    entry : item.entry,
                    reacted_info,
                };
            } );
            
            return {
                json,
                timeline_info : {
                    cursor_info : parsed.cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_likes_timeline_info()
        
        async get_bookmarks_timeline_info( options ) {
            const
                self = this;
            
            log_debug( 'get_bookmarks_timeline_info() called', options );
            options = options || {};
            
            let user_id = options.user_id,
                cursor = options.cursor,
                count = options.count,
                json = await TWITTER_API.fetch_bookmarks_timeline( cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_bookmarks_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.bookmarks ).last_error || 'fetch error',
                };
            }
            
            if ( Array.isArray( json.errors ) && json.errors.length && ! json.data ) {
                return { json, error : json.errors };
            }
            
            const parsed = parse_graphql_timeline( json );
            if ( ! parsed ) {
                return {
                    json,
                    error : json.errors || 'result JSON structure error',
                };
            }
            
            const tweet_info_list = parsed.tweets.map( ( item ) => {
                const
                    sort_id = item.sort_index || item.tweet_status.id_str,
                    date = item.sort_index ? convert_bookmark_id_to_date( item.sort_index ) : new Date( Date.parse( item.tweet_status.created_at ) || Date.now() ),
                    datetime = format_date( date, 'YYYY/MM/DD hh:mm:ss' ),
                    timestamp_ms = date.getTime(),
                    reacted_info = self.get_tweet_info_from_tweet_status( item.tweet_status );
                
                reacted_info.type = REACTION_TYPE.bookmark;
                
                return {
                    id : sort_id,
                    user_id,
                    timestamp_ms,
                    date,
                    datetime,
                    entry : item.entry,
                    reacted_info,
                };
            } );
            
            return {
                json,
                timeline_info : {
                    cursor_info : parsed.cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_bookmarks_timeline_info()
        
        async get_media_timeline_info( options ) {
            const
                self = this;
            
            log_debug( 'get_media_timeline_info() called', options );
            options = options || {};
            
            let user_id = options.user_id,
                cursor = options.cursor,
                count = options.count,
                json = await TWITTER_API.fetch_media_timeline( user_id, cursor, count ).catch( ( error ) => {
                    log_error( 'TWITTER_API.fetch_media_timeline() error:', error );
                    return null;
                } );
            
            if ( ! json ) {
                return {
                    json : null,
                    error : TWITTER_API.called_info( TIMELINE_TYPE.media ).last_error || 'fetch error',
                };
            }
            
            if ( Array.isArray( json.errors ) && json.errors.length && ! json.data ) {
                return { json, error : json.errors };
            }
            
            const parsed = parse_graphql_timeline( json );
            if ( ! parsed ) {
                return {
                    json,
                    error : json.errors || 'result JSON structure error',
                };
            }
            
            const tweet_info_list = parsed.tweets.map( item => self.get_tweet_info_from_tweet_status( item.tweet_status ) );
            
            return {
                json,
                timeline_info : {
                    cursor_info : parsed.cursor_info,
                    tweet_info_list,
                },
            };
        } // end of get_media_timeline_info()
        
        get_tweet_info_from_tweet_status( tweet_status ) {
            const
                self = this;
            
            let tweet_info = self.get_basic_tweet_info( tweet_status ),
                
                reacted_info = ( () => {
                    let retweeted_status = tweet_status.retweeted_status || {};
                    
                    if ( ! retweeted_status.id_str ) {
                        return {
                            type : REACTION_TYPE.none,
                        };
                    }
                    
                    let reacted_tweet_info = self.get_basic_tweet_info( retweeted_status );
                    
                    reacted_tweet_info.type = REACTION_TYPE.retweet;
                    
                    return reacted_tweet_info;
                } )();
            
            Object.assign( tweet_info, {
                type : REACTION_TYPE.none,
                reacted_info,
            } );
            
            return tweet_info;
        } // end of get_tweet_info_from_tweet_status()
        
        get_basic_tweet_info( tweet_status ) {
            const
                self = this;
            
            tweet_status = tweet_status || {};
            
            let tweet_info = {
                    type : REACTION_TYPE.unknown,
                    tweet_status,
                };
            
            if ( ! tweet_status.id_str ) {
                return tweet_info;
            }
            
            try {
                let user = tweet_status.user || {},
                    timestamp_ms = Date.parse( tweet_status.created_at ) || convert_tweet_id_to_utc_msec( tweet_status.id_str ),
                    date = new Date( timestamp_ms ),
                    datetime = format_date( date, 'YYYY/MM/DD hh:mm:ss' ),
                    media_list = self.get_media_list_from_tweet_status( tweet_status );
                
                Object.assign( tweet_info, {
                    id : tweet_status.id_str,
                    user_id : user.id_str || '',
                    screen_name : user.screen_name || '_unknown_',
                    user_name : user.name || '',
                    user_icon : user.profile_image_url_https || '',
                    timestamp_ms,
                    date,
                    datetime,
                    text : self.convert_tweet_text_from_tweet_status( tweet_status ),
                    media_type : ( 0 < media_list.length ) ? media_list[ 0 ].media_type : MEDIA_TYPE.nomedia,
                    media_list,
                    reply_count : tweet_status.reply_count,
                    retweet_count : tweet_status.retweet_count,
                    like_count : tweet_status.favorite_count,
                    tweet_url : 'https://x.com/' + ( user.screen_name || 'i/web' ) + '/status/' + tweet_status.id_str,
                } );
            }
            catch ( error ) {
                log_error( 'Unexpected format:', tweet_status, error );
            }
            
            return tweet_info;
        } // end of get_basic_tweet_info()
        
        convert_tweet_text_from_tweet_status( tweet_status ) {
            let tweet_text = tweet_status.full_text || '';
            
            try {
                let tweet_parts = Array.from( tweet_text ),
                    url_infos = ( tweet_status.entities || {} ).urls || [];
                
                url_infos.map( ( url_info ) => {
                    if ( ! url_info || ! Array.isArray( url_info.indices ) ) {
                        return;
                    }
                    tweet_parts[ url_info.indices[ 0 ] ] = url_info.expanded_url;
                    for ( let index = url_info.indices[ 0 ] + 1; index < url_info.indices[ 1 ]; index ++ ) {
                        tweet_parts[ index ] = '';
                    }
                } );
                tweet_text = tweet_parts.join( '' );
            }
            catch ( error ) {
                log_debug( 'failed to convert the tweet text:', error, tweet_status );
            }
            return tweet_text;
        } // end of convert_tweet_text_from_tweet_status()
        
        get_media_list_from_tweet_status( tweet_status ) {
            let source_media_infos = [];
            
            if ( tweet_status.extended_entities && Array.isArray( tweet_status.extended_entities.media ) ) {
                source_media_infos = tweet_status.extended_entities.media;
            }
            else if ( tweet_status.entities && Array.isArray( tweet_status.entities.media ) ) {
                source_media_infos = tweet_status.entities.media;
            }
            else {
                try {
                    let unified_card_info = JSON.parse( tweet_status.card.binding_values.unified_card.string_value );
                    let comp_obj = unified_card_info.component_objects && ( unified_card_info.component_objects.media_1 || Object.values( unified_card_info.component_objects ).find( c => c && c.data && c.data.id && unified_card_info.media_entities && unified_card_info.media_entities[ c.data.id ] ) );
                    if ( comp_obj && unified_card_info.media_entities ) {
                        source_media_infos = [ unified_card_info.media_entities[ comp_obj.data.id ] ];
                    }
                }
                catch ( error ) {
                    source_media_infos = [];
                }
            }
            
            return source_media_infos.map( ( source_media_info ) => {
                if ( ! source_media_info ) {
                    return { media_type : MEDIA_TYPE.unknown, media_url : null };
                }
                let media_type = MEDIA_TYPE.unknown,
                    media_url = null,
                    get_max_bitrate_video_info = ( video_infos ) => {
                        return video_infos.filter( video_info => video_info && video_info.content_type == 'video/mp4' ).reduce( ( video_info_max_bitrate, video_info ) => {
                            const br = typeof video_info.bitrate === 'number' ? video_info.bitrate : 0;
                            return ( video_info_max_bitrate.bitrate < br ) ? Object.assign( {}, video_info, { bitrate : br } ) : video_info_max_bitrate;
                        }, { bitrate : -1 } );
                    };
                
                switch ( source_media_info.type ) {
                    case 'photo' :
                        media_type = MEDIA_TYPE.image;
                        try {
                            if ( /\?/.test( source_media_info.media_url_https ) ) {
                                const u = new URL( source_media_info.media_url_https );
                                u.searchParams.set( 'name', 'orig' );
                                media_url = u.toString();
                            }
                            else {
                                media_url = source_media_info.media_url_https.replace( /\.([^.]+)$/, '?format=$1&name=orig' );
                            }
                        }
                        catch ( error ) {
                        }
                        break;
                    
                    case 'animated_gif' :
                        media_type = MEDIA_TYPE.gif;
                        media_url = get_max_bitrate_video_info( ( source_media_info.video_info || {} ).variants || [] ).url;
                        break;
                    
                    case 'video' :
                        media_type = MEDIA_TYPE.video;
                        media_url = get_max_bitrate_video_info( ( source_media_info.video_info || {} ).variants || [] ).url;
                        break;
                }
                
                return {
                    media_type,
                    media_url,
                };
            } ).filter( media => ( media.media_type != MEDIA_TYPE.unknown ) && ( media.media_url ) );
        } // end of get_media_list_from_tweet_status()
        
    }, // end of TIMELINE_TOOLBOX
    
    ClassTimelineTemplate = class {
        constructor( parameters ) {
            const
                self = this;
            
            self.parameters = parameters || {};
            
            self.timeline_type = TIMELINE_TYPE.unknown;
            self.api_type_in_use = API_TYPE_IN_USE.same_as_timeline_type;
            self.timeline_status = TIMELINE_STATUS.init;
            self.last_error = null;
            self.last_result = null;
            
            self.tweet_info_list = [];
            
            let max_tweet_id = self.requested_max_tweet_id = self.max_tweet_id = parameters.max_tweet_id,
                max_timestamp_ms = self.requested_max_timestamp_ms = self.max_timestamp_ms = parameters.max_timestamp_ms;
            
            if ( ( ! max_tweet_id ) && ( ! max_timestamp_ms ) ) {
                self.max_tweet_id = convert_utc_msec_to_tweet_id( Date.now() );
            }
            
            let filter_info = self.filter_info = parameters.filter_info || {},
                filters = [];
            
            if ( filter_info.use_media_filter && ( ! filter_info.nomedia ) ) {
                if ( filter_info.image ) {
                    filters.push( 'filter:images' );
                }
                if ( filter_info.gif ) {
                    filters.push( 'card_name:animated_gif' );
                }
                if ( filter_info.video ) {
                    filters.push( 'filter:native_video' );
                }
            }
            self.filter_string = filters.join( ' OR ' );
            self.query_base = '';
            
            self.fetch_tweets_function_map = {};
            
            return self;
        } // end of constructor()
        
        stop() {
            const
                self = this;
            
            log_debug( 'stop(): update timeline_status from:', self.timeline_status, 'to:', TIMELINE_STATUS.stop );
            
            self.timeline_status = TIMELINE_STATUS.stop;
        } // end of stop()
        
        async fetch_tweet_info() {
            const
                self = this;
            
            let tweet_info = self.tweet_info_list.shift(),
                delay_time_msec = self.delay_time_msec_until_next_call;
            
            await wait( delay_time_msec );
            
            if ( tweet_info ) {
                return tweet_info;
            }
            
            switch ( self.timeline_status ) {
                case TIMELINE_STATUS.search :
                    break;
                
                default :
                    return null;
            }
            
            await self.fetch_tweets_function().catch( ( error ) => {
                log_error( 'fetch_tweets.call():', error );
                self.last_error = error;
                self.timeline_status = TIMELINE_STATUS.error;
                return null;
            } );
            
            tweet_info = await self.fetch_tweet_info().catch( ( error ) => {
                log_error( 'self.fetch_tweet_info():', error );
                self.timeline_status = TIMELINE_STATUS.error;
                return null;
            } );
            
            return tweet_info;
        } // end of fetch_tweet_info()
        
        set_fetch_tweets_function( timeline_type, fetch_tweets_function ) {
            this.fetch_tweets_function_map[ timeline_type ] = fetch_tweets_function;
        }
        
        get fetch_tweets_function() {
            const
                self = this;
            
            let fetch_tweets_function = self.fetch_tweets_function_map[ self.current_api_type ];
            
            return fetch_tweets_function ? fetch_tweets_function : async () => { throw new Error( 'No fetch_tweets_function found for current api type: ' + self.current_api_type ); };
        }
        
        get search_query() {
            const
                self = this;
            
            let query = self.query_base;
            
            if ( self.max_tweet_id ) {
                query += ' max_id:' + self.max_tweet_id;
            }
            else if ( self.max_timestamp_ms ) {
                query += ' until:' + get_gmt_datetime( self.max_timestamp_ms + 1, true );
            }
            
            if ( self.filter_string ) {
                query += ' ' + self.filter_string;
            }
            
            return query;
        }
        
        get delay_time_msec_until_next_call() {
            return ( 0 < this.tweet_info_list.length ) ? TWITTER_API.get_remain_time_msec_until_next_call( this.current_api_type ) / this.tweet_info_list.length : 0;
        }
        
        get api_called_info() {
            return TWITTER_API.called_info( this.current_api_type );
        }
        
        get current_api_type() {
            return ( this.api_type_in_use == API_TYPE_IN_USE.same_as_timeline_type ) ? this.timeline_type : this.api_type_in_use;
        }
        
        get error_message() {
            const
                self = this,
                unknown_error = 'Unknown error';
            
            if ( self.timeline_status != TIMELINE_STATUS.error ) {
                return '';
            }
            
            let last_result = self.last_result;
            
            if ( ! last_result ) {
                return self.last_error || unknown_error;
            }
            
            if ( last_result.json && Array.isArray( last_result.json.errors ) && last_result.json.errors[ 0 ] ) {
                try {
                    return ( '[API] ' + ( last_result.json.errors[ 0 ].code || 0 ) + ': ' + last_result.json.errors[ 0 ].message ) || unknown_error;
                }
                catch ( error ) {
                }
            }
            
            return last_result.error || self.last_error || unknown_error;
        }
    }, // end of class ClassTimelineTemplate
    
    ClassUserTimeline = class extends ClassTimelineTemplate {
        constructor( parameters ) {
            super( parameters );
            
            const
                self = this,
                filter_info = self.filter_info;
            
            if ( ( filter_info.image || filter_info.gif || filter_info.video ) && ( ! ( filter_info.nomedia || filter_info.include_retweets ) ) ) {
                self.timeline_type = TIMELINE_TYPE.media;
                self.set_fetch_tweets_function( self.timeline_type, self.fetch_tweets_from_media_timeline );
            }
            else {
                self.timeline_type = TIMELINE_TYPE.user;
                self.set_fetch_tweets_function( self.timeline_type, self.fetch_tweets_from_user_timeline );
            }
            self.set_fetch_tweets_function( TIMELINE_TYPE.search, self.fetch_tweets_from_search_timeline );
            
            parameters = self.parameters;
            
            let max_tweet_id = self.max_tweet_id,
                max_timestamp_ms = self.max_timestamp_ms,
                screen_name = self.screen_name = parameters.screen_name;
            
            self.user_id = parameters.user_id || null;
            
            if ( ( ! max_tweet_id ) && ( max_timestamp_ms ) ) {
                max_tweet_id = self.max_tweet_id = convert_utc_msec_to_tweet_id( max_timestamp_ms );
                
                if ( max_tweet_id === ID_THRESHOLD ) {
                    max_tweet_id = self.max_tweet_id = null;
                }
            }
            
            // If user specified an explicit until/max_tweet_id (and didn't pass a GraphQL cursor or continue_from_limit), use SearchTimeline directly so max_id head-start works
            if ( parameters.max_tweet_id && ( ! parameters.cursor ) && ( ! parameters.continue_from_limit ) ) {
                self.api_type_in_use = API_TYPE_IN_USE.search;
            }
            
            self.cursor = parameters.cursor || null;
            self.last_cursor = null;
            self.search_cursor = null;
            self.user_info = null;
            
            self.query_base = 'from:' + screen_name + ' include:retweets include:nativeretweets';
            
            self.timeline_status = TIMELINE_STATUS.search;
            
            return self;
        } // end of constructor()
        
        async _ensure_user_info() {
            const self = this;
            if ( ! self.user_info ) {
                self.user_info = await TWITTER_API.get_user_info( { user_id : self.user_id, screen_name : self.screen_name } );
            }
            if ( ! self.user_info || ! self.user_info.id_str ) {
                self.last_error = 'Failed to get user info for @' + ( self.screen_name || self.user_id || '' );
                self.timeline_status = TIMELINE_STATUS.error;
                return null;
            }
            return self.user_info;
        }
        
        async fetch_tweets_from_user_timeline() {
            const
                self = this,
                user_info = await self._ensure_user_info();
            
            if ( ! user_info ) {
                return;
            }
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_user_timeline_info( {
                    user_id : user_info.id_str,
                    screen_name : user_info.screen_name || self.screen_name,
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.user ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_user_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( 0 < tweet_info_list.length ) {
                self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
                self.max_tweet_id = new Decimal( tweet_info_list[ tweet_info_list.length - 1 ].id ).sub( 1 ).toString();
            }
            
            if ( ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.cursor = next_cursor;
            
            if ( tweet_info_list.length <= 0 ) {
                await self.fetch_tweets_from_user_timeline();
            }
        } // end of fetch_tweets_from_user_timeline()
        
        async fetch_tweets_from_media_timeline() {
            const
                self = this,
                user_info = await self._ensure_user_info();
            
            if ( ! user_info ) {
                return;
            }
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_media_timeline_info( {
                    user_id : user_info.id_str,
                    screen_name : user_info.screen_name,
                    user_name : user_info.name,
                    user_icon : user_info.profile_image_url_https,
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.media ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_media_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( 0 < tweet_info_list.length ) {
                self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
                self.max_tweet_id = new Decimal( tweet_info_list[ tweet_info_list.length - 1 ].id ).sub( 1 ).toString();
            }
            
            if ( ( tweet_info_list.length <= 0 ) || ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.cursor = next_cursor;
        } // end of fetch_tweets_from_media_timeline()
        
        async fetch_tweets_from_search_timeline() {
            const
                self = this;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_search_timeline_info( self.search_query, {
                    cursor : self.search_cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.search ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_search_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( tweet_info_list.length <= 0 ) {
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            self.max_tweet_id = new Decimal( tweet_info_list[ tweet_info_list.length - 1 ].id ).sub( 1 ).toString();
            self.search_cursor = ( next_cursor && next_cursor !== self.search_cursor ) ? next_cursor : null;
        } // end of fetch_tweets_from_search_timeline()
    }, // end of class ClassUserTimeline
    
    ClassSearchTimeline = class extends ClassTimelineTemplate {
        constructor( parameters ) {
            super( parameters );
            
            const
                self = this;
            
            self.timeline_type = TIMELINE_TYPE.search;
            self.set_fetch_tweets_function( TIMELINE_TYPE.search, self.fetch_tweets_from_search_timeline );
            
            parameters = self.parameters;
            
            let filter_info = self.filter_info,
                specified_query = self.specified_query = parameters.specified_query || '',
                keep_since = self.keep_since = !! parameters.keep_since,
                query_base = specified_query;
            
            query_base = query_base.replace( /-?(?:until|max_id):[^\s]+(?:\s+OR\s+)?/g, ' ' );
            if ( ! keep_since ) {
                query_base = query_base.replace( /-?(?:since|since_id):[^\s]+(?:\s+OR\s+)?/g, ' ' );
            }
            
            if ( filter_info.use_media_filter ) {
                query_base = query_base
                    .replace( /-?filter:(?:media|periscope)(?:\s+OR\s+)?/g, ' ' )
                    .replace( /-?filter:(?:images)(?:\s+OR\s+)?/g, ' ' )
                    .replace( /-?card_name:animated_gif(?:\s+OR\s+)?/g, ' ' )
                    .replace( /-?filter:(?:videos|native_video|vine)(?:\s+OR\s+)?/g, ' ' );
            }
            
            self.query_base = query_base.replace( /\s+/g, ' ' ).trim();
            self.cursor = parameters.cursor || null;
            self.last_cursor = null;
            self.timeline_status = TIMELINE_STATUS.search;
            
            return self;
        }
        
        async fetch_tweets_from_search_timeline() {
            const
                self = this;
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_search_timeline_info( self.search_query, {
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.search ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_search_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( tweet_info_list.length <= 0 ) {
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            self.max_tweet_id = new Decimal( tweet_info_list[ tweet_info_list.length - 1 ].id ).sub( 1 ).toString();
            
            if ( ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                self.cursor = null;
                return;
            }
            self.cursor = next_cursor;
        }
    }, // end of class ClassSearchTimeline
    
    ClassNotificationsTimeline = class extends ClassTimelineTemplate {
        constructor( parameters ) {
            super( parameters );
            
            const
                self = this;
            
            self.timeline_type = TIMELINE_TYPE.notifications;
            self.set_fetch_tweets_function( TIMELINE_TYPE.notifications, self.fetch_tweets_from_notifications_timeline );
            self.set_fetch_tweets_function( TIMELINE_TYPE.search, self.fetch_tweets_from_search_timeline );
            
            parameters = self.parameters;
            
            let max_tweet_id = self.max_tweet_id,
                max_timestamp_ms = self.max_timestamp_ms;
            
            self.screen_name = parameters.screen_name;
            
            if ( ! max_timestamp_ms ) {
                max_timestamp_ms = self.max_timestamp_ms = convert_tweet_id_to_utc_msec( max_tweet_id );
            }
            
            self.cursor = parameters.cursor || null;
            self.last_cursor = null;
            self.search_cursor = null;
            self.query_base = 'to:' + self.screen_name + ' -from:' + self.screen_name + ' exclude:retweets';
            self.timeline_status = TIMELINE_STATUS.search;
            
            return self;
        }
        
        async fetch_tweets_from_notifications_timeline() {
            const
                self = this;
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_notifications_timeline_info( {
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.notifications ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_notifications_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( 0 < tweet_info_list.length ) {
                self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            }
            
            if ( ( tweet_info_list.length <= 0 ) || ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                self.api_type_in_use = API_TYPE_IN_USE.search;
                self.max_tweet_id = null;
                return;
            }
            
            self.cursor = next_cursor;
        }
        
        async fetch_tweets_from_search_timeline() {
            const
                self = this;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_search_timeline_info( self.search_query, {
                    cursor : self.search_cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.search ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_search_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( tweet_info_list.length <= 0 ) {
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            self.max_tweet_id = new Decimal( tweet_info_list[ tweet_info_list.length - 1 ].id ).sub( 1 ).toString();
            self.search_cursor = ( next_cursor && next_cursor !== self.search_cursor ) ? next_cursor : null;
        }
    }, // end of class ClassNotificationsTimeline
    
    ClassLikesTimeline = class extends ClassTimelineTemplate {
        constructor( parameters ) {
            super( parameters );
            
            const
                self = this;
            
            self.timeline_type = TIMELINE_TYPE.likes;
            self.set_fetch_tweets_function( TIMELINE_TYPE.likes, self.fetch_tweets_from_likes_timeline );
            
            parameters = self.parameters;
            
            self.user_id = parameters.user_id;
            self.screen_name = parameters.screen_name;
            self.cursor = parameters.cursor || null;
            self.last_cursor = null;
            self.user_info = null;
            self.timeline_status = TIMELINE_STATUS.search;
            
            return self;
        }
        
        async fetch_tweets_from_likes_timeline() {
            const
                self = this;
            
            let user_info = self.user_info;
            
            if ( ! user_info ) {
                user_info = self.user_info = await TWITTER_API.get_user_info( { user_id : self.user_id, screen_name : self.screen_name } );
            }
            
            if ( ! user_info || ! user_info.id_str ) {
                self.last_error = 'Failed to get user info for @' + ( self.screen_name || self.user_id || '' );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_likes_timeline_info( {
                    user_id : user_info.id_str,
                    screen_name : user_info.screen_name,
                    user_name : user_info.name,
                    user_icon : user_info.profile_image_url_https,
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.likes ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_likes_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( ( tweet_info_list.length <= 0 ) || ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                if ( 0 < tweet_info_list.length ) {
                    self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
                }
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            self.cursor = next_cursor;
        }
    }, // end of class ClassLikesTimeline
    
    ClassBookmarksTimeline = class extends ClassTimelineTemplate {
        constructor( parameters ) {
            super( parameters );
            
            const
                self = this;
            
            self.timeline_type = TIMELINE_TYPE.bookmarks;
            self.set_fetch_tweets_function( TIMELINE_TYPE.bookmarks, self.fetch_tweets_from_bookmarks_timeline );
            
            parameters = self.parameters;
            
            self.user_id = parameters.user_id;
            self.screen_name = parameters.screen_name;
            self.cursor = parameters.cursor || null;
            self.last_cursor = null;
            self.user_info = null;
            self.timeline_status = TIMELINE_STATUS.search;
            
            return self;
        }
        
        async fetch_tweets_from_bookmarks_timeline() {
            const
                self = this;
            
            let user_info = self.user_info;
            
            if ( ! user_info && ( self.user_id || self.screen_name ) ) {
                user_info = self.user_info = await TWITTER_API.get_user_info( { user_id : self.user_id, screen_name : self.screen_name } ).catch( () => null );
            }
            user_info = user_info || { id_str : '', screen_name : self.screen_name || '', name : '', profile_image_url_https : '' };
            
            self.last_cursor = self.cursor;
            
            let result = self.last_result = await TIMELINE_TOOLBOX.get_bookmarks_timeline_info( {
                    user_id : user_info.id_str,
                    screen_name : user_info.screen_name,
                    user_name : user_info.name,
                    user_icon : user_info.profile_image_url_https,
                    cursor : self.cursor,
                    count : TWITTER_API.definition( TIMELINE_TYPE.bookmarks ).tweet_number.limit,
                } ).catch( ( error ) => {
                    log_error( 'TIMELINE_TOOLBOX.get_bookmarks_timeline_info():', error );
                    self.last_error = error;
                    return null;
                } );
            
            if ( ( ! result ) || ( ! result.timeline_info ) ) {
                log_error( 'unknown result:', result );
                self.timeline_status = TIMELINE_STATUS.error;
                return;
            }
            
            let cursor_info = result.timeline_info.cursor_info || {},
                tweet_info_list = result.timeline_info.tweet_info_list || [],
                next_cursor = cursor_info.bottom && cursor_info.bottom.value;
            
            if ( ( tweet_info_list.length <= 0 ) || ( ! next_cursor ) || ( next_cursor === self.cursor ) ) {
                if ( 0 < tweet_info_list.length ) {
                    self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
                }
                self.timeline_status = TIMELINE_STATUS.end;
                return;
            }
            
            self.tweet_info_list = self.tweet_info_list.concat( tweet_info_list );
            self.cursor = next_cursor;
        }
    }, // end of class ClassBookmarksTimeline
    
    ClassLikesLegacyTimeline = ClassLikesTimeline,
    
    CLASS_TIMELINE_SET = {
        [ TIMELINE_TYPE.user ] : ClassUserTimeline,
        [ TIMELINE_TYPE.search ] : ClassSearchTimeline,
        [ TIMELINE_TYPE.notifications ] : ClassNotificationsTimeline,
        [ TIMELINE_TYPE.likes_legacy ] : ClassLikesLegacyTimeline,
        [ TIMELINE_TYPE.likes ] : ClassLikesTimeline,
        [ TIMELINE_TYPE.bookmarks ] : ClassBookmarksTimeline,
    };


Object.assign( exports, {
    version : VERSION,
    module_name : MODULE_NAME,
    debug_mode : DEFAULT_DEBUG_MODE,
    
    logged_script_name : DEFAULT_SCRIPT_NAME,
    log_debug,
    log,
    log_info,
    log_error,
    
    TIMELINE_TYPE,
    TIMELINE_STATUS,
    REACTION_TYPE,
    MEDIA_TYPE,
    
    TWITTER_API,
    TIMELINE_TOOLBOX,
    
    CLASS_TIMELINE_SET,
    
    unwrap_user_result,
    unwrap_tweet_result,
    normalize_card,
    normalize_graphql_tweet,
    normalize_syndication_tweet,
    parse_graphql_timeline,
    get_syndication_token,
} );

} )( ( typeof exports != 'undefined' ) ? exports : context_global[ MODULE_NAME ] = {} );

} )();
