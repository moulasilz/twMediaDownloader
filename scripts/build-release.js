'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('../src/js/jszip.min.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const ARCHIVES_DIR = path.join(ROOT_DIR, 'archives');

const ACTIVE_JS_FILES = [
    'js/background.js',
    'js/browser_info.js',
    'js/decimal.min.js',
    'js/graphql_interceptor.js',
    'js/init.js',
    'js/jquery.min.js',
    'js/jszip.min.js',
    'js/main_react.user.js',
    'js/main_tweetdeck.user.js',
    'js/options.js',
    'js/timeline.js',
    'js/zip_worker.js',
];

const STATIC_SHARED_FILES = [
    '_locales/en/messages.json',
    '_locales/ja/messages.json',
    'css/options.css',
    'html/options.html',
];

function readJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getImgFiles() {
    const imgDir = path.join(SRC_DIR, 'img');
    return fs.readdirSync(imgDir)
        .filter((name) => fs.statSync(path.join(imgDir, name)).isFile())
        .sort()
        .map((name) => `img/${name}`);
}

function collectManifestPaths(manifest) {
    const paths = new Set();

    if (manifest.icons) {
        Object.values(manifest.icons).forEach((p) => paths.add(p));
    }
    if (Array.isArray(manifest.content_scripts)) {
        manifest.content_scripts.forEach((cs) => {
            if (Array.isArray(cs.js)) {
                cs.js.forEach((p) => paths.add(p));
            }
            if (Array.isArray(cs.css)) {
                cs.css.forEach((p) => paths.add(p));
            }
        });
    }
    if (Array.isArray(manifest.web_accessible_resources)) {
        manifest.web_accessible_resources.forEach((item) => {
            if (typeof item === 'string') {
                paths.add(item);
            } else if (item && Array.isArray(item.resources)) {
                item.resources.forEach((p) => paths.add(p));
            }
        });
    }
    if (manifest.background) {
        if (manifest.background.service_worker) {
            paths.add(manifest.background.service_worker);
        }
        if (Array.isArray(manifest.background.scripts)) {
            manifest.background.scripts.forEach((p) => paths.add(p));
        }
    }
    if (manifest.options_ui && manifest.options_ui.page) {
        paths.add(manifest.options_ui.page);
    }
    const action = manifest.action || manifest.browser_action;
    if (action) {
        if (typeof action.default_icon === 'string') {
            paths.add(action.default_icon);
        } else if (action.default_icon && typeof action.default_icon === 'object') {
            Object.values(action.default_icon).forEach((p) => paths.add(p));
        }
        if (action.default_popup) {
            paths.add(action.default_popup);
        }
    }

    return Array.from(paths).sort();
}

async function createArchive(archivePath, manifestText, extraFiles, sharedFiles) {
    const zip = new JSZip();
    zip.file('manifest.json', manifestText);

    const allFiles = [...extraFiles, ...sharedFiles];
    for (const relPath of allFiles) {
        const posixPath = relPath.split(path.sep).join('/');
        const fullPath = path.join(SRC_DIR, ...posixPath.split('/'));
        if (!fs.existsSync(fullPath)) {
            throw new Error(`Missing source file for archive: ${fullPath}`);
        }
        zip.file(posixPath, fs.readFileSync(fullPath));
    }

    const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
        platform: 'UNIX',
    });

    fs.writeFileSync(archivePath, buffer);
    return buffer;
}

async function verifyArchive(archivePath, expectedManifestVersion, expectedVersion) {
    const buffer = fs.readFileSync(archivePath);
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.keys(zip.files);

    for (const entryName of entries) {
        if (entryName.includes('\\')) {
            throw new Error(`Archive ${path.basename(archivePath)} contains backslash entry: ${entryName}`);
        }
    }

    if (!zip.files['manifest.json']) {
        throw new Error(`Archive ${path.basename(archivePath)} missing manifest.json`);
    }

    const manifestJson = JSON.parse(await zip.files['manifest.json'].async('string'));
    if (manifestJson.manifest_version !== expectedManifestVersion) {
        throw new Error(
            `Archive ${path.basename(archivePath)} expected manifest_version ${expectedManifestVersion}, got ${manifestJson.manifest_version}`
        );
    }
    if (manifestJson.version !== expectedVersion) {
        throw new Error(
            `Archive ${path.basename(archivePath)} expected version ${expectedVersion}, got ${manifestJson.version}`
        );
    }

    const referencedPaths = collectManifestPaths(manifestJson);
    for (const refPath of referencedPaths) {
        if (!zip.files[refPath]) {
            throw new Error(
                `Archive ${path.basename(archivePath)} missing manifest-referenced file: ${refPath}`
            );
        }
    }

    return {
        fileCount: entries.filter((name) => !zip.files[name].dir).length,
        bytes: buffer.length,
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
}

async function main() {
    const chromeManifestPath = path.join(SRC_DIR, 'manifest-chrome.json');
    const firefoxManifestPath = path.join(SRC_DIR, 'manifest-firefox.json');

    const chromeManifestText = fs.readFileSync(chromeManifestPath, 'utf8');
    const firefoxManifestText = fs.readFileSync(firefoxManifestPath, 'utf8');

    const chromeManifest = JSON.parse(chromeManifestText);
    const firefoxManifest = JSON.parse(firefoxManifestText);

    if (chromeManifest.version !== firefoxManifest.version) {
        throw new Error(
            `Version mismatch between manifest-chrome.json (${chromeManifest.version}) and manifest-firefox.json (${firefoxManifest.version})`
        );
    }

    const version = chromeManifest.version;
    fs.mkdirSync(ARCHIVES_DIR, { recursive: true });

    const targets = [
        {
            filename: `twMediaDownloader-v${version}-chromium.zip`,
            manifestText: chromeManifestText,
            expectedManifestVersion: 3,
            extraFiles: ['background-wrapper.js'],
        },
        {
            filename: `twMediaDownloader-v${version}-firefox.xpi`,
            manifestText: firefoxManifestText,
            expectedManifestVersion: 2,
            extraFiles: [],
        },
        {
            filename: `twMediaDownloader-v${version}-firefox.zip`,
            manifestText: firefoxManifestText,
            expectedManifestVersion: 2,
            extraFiles: [],
        },
    ];

    const sharedFiles = [
        ...STATIC_SHARED_FILES,
        ...getImgFiles(),
        ...ACTIVE_JS_FILES,
    ];

    const sha256Lines = [];

    // Remove stale release artifacts for this version and previous SHA256SUMS.txt
    const checksumPath = path.join(ARCHIVES_DIR, 'SHA256SUMS.txt');
    if (fs.existsSync(checksumPath)) {
        fs.unlinkSync(checksumPath);
    }
    for (const target of targets) {
        const outPath = path.join(ARCHIVES_DIR, target.filename);
        if (fs.existsSync(outPath)) {
            fs.unlinkSync(outPath);
        }

        await createArchive(outPath, target.manifestText, target.extraFiles, sharedFiles);
        const info = await verifyArchive(outPath, target.expectedManifestVersion, version);
        sha256Lines.push(`${info.sha256}  ${target.filename}`);
        console.log(
            `[OK] ${target.filename} (MV${target.expectedManifestVersion}, v${version}, ${info.fileCount} files, ${info.bytes} bytes, sha256=${info.sha256})`
        );
    }

    fs.writeFileSync(checksumPath, sha256Lines.join('\n') + '\n', 'utf8');
    console.log(`[OK] SHA256SUMS.txt written to ${checksumPath}`);
}

main().catch((err) => {
    console.error('[ERROR]', err);
    process.exit(1);
});
