( function ( w, d ) {

'use strict';

w.chrome = ( ( typeof chrome != 'undefined' ) && chrome.runtime ) ? chrome : browser;

var SCRIPT_NAME = 'twMediaDownloader',
    DEBUG = false,
    MANIFEST_VERSION = chrome.runtime.getManifest().manifest_version,
    TAB_INFOS_STORAGE_KEY = 'CONTENT_TAB_INFOS',
    CONTENT_TAB_INFOS = {};

function log_debug() {
    if ( ! DEBUG ) {
        return;
    }
    console.log.apply( console, arguments );
} // end of log_debug()

function log_error() {
    console.error.apply( console, arguments );
} // end of log_error()


function get_values( name_list ) {
    
    return new Promise( function ( resolve, reject ) {
        if ( typeof name_list == 'string' ) {
            name_list = [ name_list ];
        }
        
        chrome.storage.local.get( name_list, function ( items ) {
            resolve( items || {} );
        } );
    } );
    
} // end of get_values()


function get_session_storage() {
    try {
        if ( chrome.storage && chrome.storage.session ) {
            return chrome.storage.session;
        }
    }
    catch ( error ) {
    }
    return null;
}

async function get_tab_infos() {
    const session_storage = get_session_storage();
    if ( ! session_storage ) {
        return CONTENT_TAB_INFOS;
    }
    try {
        const result = await session_storage.get( TAB_INFOS_STORAGE_KEY );
        const map = ( result && result[ TAB_INFOS_STORAGE_KEY ] && typeof result[ TAB_INFOS_STORAGE_KEY ] === 'object' )
            ? result[ TAB_INFOS_STORAGE_KEY ]
            : {};
        CONTENT_TAB_INFOS = map;
        w.CONTENT_TAB_INFOS = map;
        return map;
    }
    catch ( error ) {
        return CONTENT_TAB_INFOS;
    }
}

async function set_tab_info( tab_id, info ) {
    if ( ! tab_id ) {
        return;
    }
    const map = await get_tab_infos();
    map[ tab_id ] = Object.assign( {}, info || {}, { tab_id : tab_id } );
    CONTENT_TAB_INFOS = map;
    w.CONTENT_TAB_INFOS = map;
    const session_storage = get_session_storage();
    if ( session_storage ) {
        try {
            await session_storage.set( { [ TAB_INFOS_STORAGE_KEY ] : map } );
        }
        catch ( error ) {
        }
    }
}

async function delete_tab_info( tab_id ) {
    if ( ! tab_id ) {
        return;
    }
    const map = await get_tab_infos();
    if ( Object.prototype.hasOwnProperty.call( map, tab_id ) ) {
        delete map[ tab_id ];
        CONTENT_TAB_INFOS = map;
        w.CONTENT_TAB_INFOS = map;
        const session_storage = get_session_storage();
        if ( session_storage ) {
            try {
                await session_storage.set( { [ TAB_INFOS_STORAGE_KEY ] : map } );
            }
            catch ( error ) {
            }
        }
    }
}

if ( chrome.tabs && chrome.tabs.onRemoved ) {
    chrome.tabs.onRemoved.addListener( ( tab_id ) => {
        delete_tab_info( tab_id );
    } );
}


var reload_tabs = ( () => {
    var reg_host = /(?:^|\.)x\.com$/i,
        
        reload_tab = ( tab_info ) => {
            log_debug( 'reload_tab():', tab_info );
            var tab_id = tab_info.tab_id;
            
            chrome.tabs.sendMessage( tab_id, {
                type : 'RELOAD_REQUEST',
            }, {
            }, ( response ) => {
                log_debug( 'response', response );
                if ( chrome.runtime.lastError || ( ! response ) ) {
                    // タブが存在しないか、応答が無ければ chrome.runtime.lastError 発生→タブ情報を削除
                    delete_tab_info( tab_id );
                    log_debug( 'tab or content_script does not exist: tab_id=', tab_id, '=> removed:', tab_info );
                }
            } );
        };
    
    return async () => {
        const tab_infos = await get_tab_infos();
        log_debug( 'reload_tabs():', tab_infos );
        Object.values( tab_infos ).forEach( ( tab_info ) => {
            log_debug( tab_info );
            
            try {
                if ( ! reg_host.test( new URL( tab_info.url ).hostname ) ) {
                    return;
                }
            }
            catch ( error ) {
                return;
            }
            
            reload_tab( tab_info );
        } );
    };
} )();

var request_tab_sorting = ( () => {
    var sort_index_to_tab_id_map_map = {},
        callback_map = {},
        
        get_tab_index = ( tab_id ) => {
            return new Promise( ( resolve, reject ) => {
                chrome.tabs.get( tab_id, ( tab ) => {
                    if ( chrome.runtime.lastError || ! tab ) {
                        resolve( 0 );
                        return;
                    }
                    resolve( tab.index );
                } );
            } );
        },
        
        move_tab_to_index = ( tab_id, tab_index ) => {
            return new Promise( ( resolve, reject ) => {
                chrome.tabs.move( tab_id, {
                    index : tab_index,
                }, ( tab ) => {
                    resolve( tab );
                } );
            } );
        },
        
        start_tab_sorting = ( request_id, sorted_tab_id_list, sorted_tab_index_list ) => {
            Promise.all( sorted_tab_id_list.map( ( tab_id, index ) => {
                return move_tab_to_index( tab_id, sorted_tab_index_list[ index ] );
            } ) ).then( ( tab_list ) => {
                finish( request_id, sorted_tab_id_list );
            } );
        },
        
        finish = ( request_id, sorted_tab_id_list ) => {
            sorted_tab_id_list.forEach( ( tab_id ) => {
                var callback = callback_map[ tab_id ];
                
                if ( typeof callback == 'function' ) {
                    callback();
                }
                delete callback_map[ tab_id ];
            } );
            
            delete sort_index_to_tab_id_map_map[ request_id ];
        };
        
    return ( tab_id, request_id, total, sort_index, callback ) => {
        var sort_index_to_tab_id_map = sort_index_to_tab_id_map_map[ request_id ] = sort_index_to_tab_id_map_map[ request_id ] || {};
        
        sort_index_to_tab_id_map[ sort_index ] = tab_id;
        callback_map[ tab_id ] = callback;
        
        if ( Object.keys( sort_index_to_tab_id_map ).length < Number( total ) ) {
            return;
        }
        
        var sorted_tab_id_list = Object.keys( sort_index_to_tab_id_map )
            .sort( ( a, b ) => Number( a ) - Number( b ) )
            .map( key => sort_index_to_tab_id_map[ key ] );
        
        Promise.all( sorted_tab_id_list.map( get_tab_index ) )
        .then( ( tab_index_list ) => {
            var sorted_tab_index_list = tab_index_list.slice( 0 ).sort( ( a, b ) => Number( a ) - Number( b ) );
            
            start_tab_sorting( request_id, sorted_tab_id_list, sorted_tab_index_list );
        } );
    };
} )(); // end of request_tab_sorting()


function arraybuffer_to_base64( buffer ) {
    const bytes = new Uint8Array( buffer );
    const chunk_size = 0x8000;
    const chunks = [];
    for ( let i = 0; i < bytes.length; i += chunk_size ) {
        chunks.push( String.fromCharCode.apply( null, bytes.subarray( i, i + chunk_size ) ) );
    }
    return btoa( chunks.join( '' ) );
}


function on_message( message, sender, sendResponse ) {
    log_debug( '*** on_message():', message, sender );
    
    var type = message && message.type,
        response = {},
        tab_id = sender && sender.tab && sender.tab.id;
    
    switch ( type ) {
        case 'GET_OPTIONS': {
            var names = message.names,
                namespace = message.namespace;
            
            response = {};
            
            if ( typeof names == 'string' ) {
                names = [ names ];
            }
            
            get_values( names.map( function ( name ) {
                return ( ( namespace ) ? ( String( namespace ) + '_' ) : '' ) + name;
            } ) )
                .then( options => {
                    options.INCOGNITO_MODE = ( sender.tab && sender.tab.incognito ) ? '1' : '0';
                    sendResponse( options );
                } );
            
            return true;
        }
        
        case 'RELOAD_TABS': {
            reload_tabs().then( () => {
                sendResponse( response );
            } );
            return true;
        }
        
        case 'NOTIFICATION_ONLOAD' : {
            log_debug( 'NOTIFICATION_ONLOAD: tab_id', tab_id, message );
            set_tab_info( tab_id, message.info ).then( () => {
                sendResponse( response );
            } );
            return true;
        }
        
        case 'NOTIFICATION_ONUNLOAD' : {
            log_debug( 'NOTIFICATION_ONUNLOAD: tab_id', tab_id, message );
            delete_tab_info( tab_id ).then( () => {
                sendResponse( response );
            } );
            return true;
        }
        
        case 'TAB_SORT_REQUEST' : {
            log_debug( 'TAB_SORT_REQUEST: tab_id', tab_id, message );
            if ( tab_id ) {
                request_tab_sorting( tab_id, message.request_id, message.total, message.sort_index, () => {
                    sendResponse( {
                        result : 'OK',
                    } );
                } );
            }
            else {
                sendResponse( { result : 'NG' } );
            }
            return true;
        }
        
        case 'FETCH_JSON' : {
            log_debug( 'FETCH_JSON', message );
            
            fetch( message.url, message.options || {} )
            .then( async ( res ) => {
                const text = await res.text();
                let parsed = null;
                try {
                    parsed = text ? JSON.parse( text ) : null;
                }
                catch ( parse_error ) {
                    parsed = null;
                }
                if ( ! res.ok ) {
                    sendResponse( {
                        ok : false,
                        status : res.status,
                        error : 'HTTP ' + res.status + ' ' + res.statusText,
                        json : parsed,
                    } );
                    return;
                }
                if ( parsed === null ) {
                    sendResponse( {
                        ok : false,
                        status : res.status,
                        error : 'Invalid JSON response',
                    } );
                    return;
                }
                sendResponse( {
                    ok : true,
                    status : res.status,
                    json : parsed,
                } );
            } )
            .catch( ( error ) => {
                const err_msg = ( error && error.message ) ? error.message : String( error );
                log_error( 'FETCH_JSON => error', err_msg );
                
                sendResponse( {
                    ok : false,
                    error : err_msg,
                } );
            } );
            return true;
        }
        
        case 'FETCH_MEDIA' : {
            log_debug( 'FETCH_MEDIA', message );
            
            fetch( message.url, message.options || {} )
            .then( async ( res ) => {
                if ( ! res.ok ) {
                    sendResponse( {
                        ok : false,
                        status : res.status,
                        error : 'HTTP ' + res.status + ' ' + res.statusText,
                    } );
                    return;
                }
                const buffer = await res.arrayBuffer();
                const contentType = res.headers.get( 'content-type' ) || 'application/octet-stream';
                sendResponse( {
                    ok : true,
                    status : res.status,
                    contentType,
                    base64 : arraybuffer_to_base64( buffer ),
                } );
            } )
            .catch( ( error ) => {
                const err_msg = ( error && error.message ) ? error.message : String( error );
                log_error( 'FETCH_MEDIA => error', err_msg );
                sendResponse( {
                    ok : false,
                    error : err_msg,
                } );
            } );
            return true;
        }
        
        case 'GET_TAB_INFO' : {
            log_debug( 'GET_TAB_INFO', message );
            get_tab_infos().then( ( tab_infos ) => {
                sendResponse( {
                    tab_info : tab_infos[ message.tab_id ],
                } );
            } );
            return true;
        }
        
        case 'BULK_DOWNLOAD_REQUEST_FROM_OPTIONS' : {
            log_debug( 'BULK_DOWNLOAD_REQUEST_FROM_OPTIONS', message );
            
            bulk_download_request( message.tab, message.kind );
            
            sendResponse( {
                result : 'OK',
            } );
            return true;
        }
        
        default:
            log_error( `Unsupported message: ${type}` );
            sendResponse( {
                result : 'NG',
            } );
            return true;
    }
} // end of on_message()


function bulk_download_request( tab, kind ) {
    if ( ( ! tab ) || ( ! tab.id ) ) {
        log_error( '[bulk_download_request()] tab error', tab, kind );
        return;
    }
    
    chrome.tabs.sendMessage( tab.id, {
        type : 'BULK_DOWNLOAD_REQUEST',
        kind : kind,
    }, ( response ) => {
        log_debug( '[BULK_DOWNLOAD_REQUEST] response:', response );
        if ( ( chrome.runtime.lastError ) || ( response === undefined ) || ( ! response.url ) ) {
            return;
        }
    } );
} // end of bulk_download_request()


chrome.runtime.onMessage.addListener( on_message );

chrome.commands.onCommand.addListener( ( command ) => {
    let callback;
    
    switch ( command ) {
        case 'bulk_download' :
            callback = ( active_tab ) => bulk_download_request( active_tab, 'media' );
            break;
        
        case 'bulk_download_likes' :
            callback = ( active_tab ) => bulk_download_request( active_tab, 'likes' );
            break;
        
        default :
            return;
    }
    
    chrome.tabs.query( { active : true, currentWindow : true }, tabs => {
        if ( tabs && tabs[ 0 ] ) {
            callback( tabs[ 0 ] );
        }
    } );
} );

Object.assign( w, {
    CONTENT_TAB_INFOS,
    get_tab_infos,
    log_debug,
    log_error,
    reload_tabs,
    bulk_download_request,
} );

} )(
    ( typeof window !== 'undefined' ? window : self ),
    ( typeof document !== 'undefined' ? document : self.document )
);

// ■ end of file
