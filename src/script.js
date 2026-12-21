/** Boost OS — Alpine.js application state and behavior.
 * Browser storage retains preferences; external providers supply discovery content.
 * Keep HTML bindings in sync when renaming state or methods.
 */
function boost() {
    let audio = null, master = null, sources = [];
    return {
        /* Appearance studio and wallpaper framing */
        settingsPage: '',
        previewWide: false,
        frameDrag: null,
        frameStart(e) {
            this.frameDrag = {
                x: e.clientX,
                y: e.clientY,
                px: this.prefs.posX,
                py: this.prefs.posY
            };
        },
        frameMove(e) {
            if (!this.frameDrag)
                return;
            let r = e.currentTarget.getBoundingClientRect(), s = this.frameDrag;
            this.prefs.posX = Math.max(0, Math.min(100, s.px - (e.clientX - s.x) / r.width * 100));
            this.prefs.posY = Math.max(0, Math.min(100, s.py - (e.clientY - s.y) / r.height * 100));
        },
        frameEnd() {
            if (this.frameDrag) {
                this.frameDrag = null;
                this.save();
            }
        },
        /* Listen: playback state and resume persistence */
        currentMedia: null,
        listenTab: 'Discover',
        listenResume: (() => {
            try {
                return JSON.parse(localStorage.getItem('boost-listen-resume'));
            }
            catch (e) {
                return null;
            }
        })(),
        rememberListen() {
            let m = this.currentMedia;
            if (!m || !this.audioDuration || !this.audioTime || m.url.startsWith('blob:'))
                return;
            this.listenResume = { ...m, time: this.audioTime, duration: this.audioDuration };
            try {
                localStorage.setItem('boost-listen-resume', JSON.stringify(this.listenResume));
            }
            catch (e) { }
        },
        resumeListen() {
            let m = this.listenResume;
            if (!m)
                return;
            this.playMedia(m);
            let a = this.$refs.nativeMusic;
            if (a) {
                let seek = () => {
                    if (Number.isFinite(a.duration))
                        a.currentTime = Math.min(m.time, a.duration);
                };
                if (a.readyState >= 1)
                    seek();
                else
                    a.addEventListener('loadedmetadata', seek, { once: true });
            }
        },
        /* Application management and favorite reordering */
        manageTab: 'Favorites',
        playerExpanded: false,
        dragFav: null,
        dragPointer: null,
        dragFavorite(e) {
            if (this.dragFav === null || e.pointerId !== this.dragPointer)
                return;
            let row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-favorite]');
            let list = row?.closest('.favorites-group');
            let scroll = document.querySelector('.shell>.content');
            if (scroll) {
                let r = scroll.getBoundingClientRect();
                if (e.clientY > r.bottom - 45)
                    scroll.scrollTop += 12;
                else if (e.clientY < r.top + 45)
                    scroll.scrollTop -= 12;
            }
            if (!row || !list)
                return;
            let a = this.fav.indexOf(this.dragFav), b = this.fav.indexOf(row.dataset.favorite);
            if (a >= 0 && b >= 0 && a !== b) {
                let [v] = this.fav.splice(a, 1);
                this.fav.splice(b, 0, v);
            }
        },
        finishFavorite(e) {
            this.dragFavorite(e);
            this.dragFav = null;
            this.dragPointer = null;
            this.save();
        },
        dropFavorite(e) {
            let target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-favorite]')?.dataset.favorite;
            let a = this.fav.indexOf(this.dragFav), b = this.fav.indexOf(target);
            if (a >= 0 && b >= 0 && a !== b) {
                let [v] = this.fav.splice(a, 1);
                this.fav.splice(b, 0, v);
                this.save();
            }
        },
        /* Audio library, sleep timer and local files */
        sleepTimer: null,
        localAudioUrl: null,
        favoriteMedia(m) {
            let i = this.savedMedia.findIndex(x => x.url === m.url);
            if (i >= 0)
                this.savedMedia.splice(i, 1);
            else
                this.savedMedia.push({ ...m });
            this.saveMediaList();
        },
        sleepAudio(n) {
            clearTimeout(this.sleepTimer);
            if (n)
                this.sleepTimer = setTimeout(() => this.$refs.nativeMusic?.pause(), n * 60000);
        },
        localAudio(e) {
            let f = e.target.files?.[0];
            if (!f)
                return;
            if (this.localAudioUrl)
                URL.revokeObjectURL(this.localAudioUrl);
            this.localAudioUrl = URL.createObjectURL(f);
            this.playMedia({ name: f.name, url: this.localAudioUrl, stream: true });
        },
        /* Audio discovery and remote search providers */
        audioSource: 'Archive',
        audioResults: [],
        audioStatus: '',
        audioSeq: 0,
        audioCategories: [
            {
                name: 'Meditation',
                icon: 'spa',
                source: 'Archive',
                query: 'meditation music'
            },
            {
                name: 'Nature',
                icon: 'tree',
                source: 'Archive',
                query: 'nature sounds'
            },
            {
                name: 'Sleep',
                icon: 'moon',
                source: 'Archive',
                query: 'sleep ambient'
            },
            {
                name: 'Focus',
                icon: 'brain',
                source: 'Archive',
                query: 'instrumental ambient'
            },
            {
                name: 'Podcasts',
                icon: 'microphone',
                source: 'Podcasts',
                query: 'mindfulness'
            },
            {
                name: 'Audiobooks',
                icon: 'book-open',
                source: 'Audiobooks',
                query: 'nature'
            }
        ],
        async searchAudio() {
            let q = this.mediaQuery.trim(), seq = ++this.audioSeq;
            this.audioResults = [];
            if (!q) {
                this.audioStatus = 'Enter a search term';
                return;
            }
            this.audioStatus = 'Searching…';
            let get = async (u) => {
                let r = await fetch(u);
                if (!r.ok)
                    throw Error(r.status);
                return r.json();
            };
            try {
                let results = [];
                if (this.audioSource === 'Radio') {
                    let d = await get('https://de1.api.radio-browser.info/json/stations/search?name=' + encodeURIComponent(q) + '&limit=20&hidebroken=true');
                    results = d.filter(x => x.url_resolved && x.url_resolved.startsWith('https:') && !x.hls).map(x => ({
                        name: x.name,
                        url: x.url_resolved,
                        page: x.homepage || x.url_resolved,
                        creator: x.country,
                        art: x.favicon,
                        stream: true
                    }));
                }
                else if (this.audioSource === 'Podcasts') {
                    let d = await get('https://itunes.apple.com/search?media=podcast&entity=podcast&limit=12&term=' + encodeURIComponent(q));
                    let feeds = await Promise.allSettled(d.results.filter(x => x.feedUrl).slice(0, 8).map(async (x) => {
                        let r = await fetch(x.feedUrl);
                        if (!r.ok)
                            throw Error();
                        let xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
                        return [...xml.querySelectorAll('item')].slice(0, 3).map(i => ({
                            name: i.querySelector('title')?.textContent || x.collectionName,
                            url: i.querySelector('enclosure')?.getAttribute('url'),
                            page: x.collectionViewUrl,
                            creator: x.collectionName,
                            art: x.artworkUrl100,
                            duration: i.querySelector('duration')?.textContent,
                            stream: true
                        })).filter(i => i.url?.startsWith('https:'));
                    }));
                    results = feeds.flatMap(x => x.status === 'fulfilled' ? x.value : []);
                }
                else {
                    let query = 'mediatype:audio AND (' + q.replace(/["\\]/g, ' ') + ')' + (this.audioSource === 'Audiobooks' ? ' AND collection:librivoxaudio' : ' AND (collection:opensource_audio OR collection:netlabels OR collection:audio_music) AND NOT (subject:podcast OR subject:sermon OR collection:audio_podcast)');
                    let d = await get('https://archive.org/advancedsearch.php?q=' + encodeURIComponent(query) + '&fl[]=identifier&fl[]=title&fl[]=creator&rows=18&output=json');
                    let tracks = await Promise.allSettled(d.response.docs.map(async (x) => {
                        let m = await get('https://archive.org/metadata/' + encodeURIComponent(x.identifier));
                        let f = (m.files || []).find(f => /\.(mp3|ogg|m4a)$/i.test(f.name) && f.private !== 'true');
                        return f ? {
                            name: x.title,
                            url: 'https://archive.org/download/' + encodeURIComponent(x.identifier) + '/' + f.name.split('/').map(encodeURIComponent).join('/'),
                            page: 'https://archive.org/details/' + encodeURIComponent(x.identifier),
                            creator: Array.isArray(x.creator) ? x.creator.join(', ') : x.creator,
                            art: 'https://archive.org/services/img/' + encodeURIComponent(x.identifier),
                            stream: true
                        } : null;
                    }));
                    results = tracks.flatMap(x => x.status === 'fulfilled' && x.value ? [x.value] : []);
                }
                if (seq !== this.audioSeq)
                    return;
                if (this.audioSource === 'Archive') {
                    results = results.filter(x => !/\b(podcast|sermon|church service|homily)\b/i.test(x.name + ' ' + (x.creator || '')));
                    let terms = q.toLowerCase().split(/\s+/);
                    results.sort((a, b) => terms.filter(t => b.name.toLowerCase().includes(t)).length - terms.filter(t => a.name.toLowerCase().includes(t)).length);
                }
                this.audioResults = results;
                this.audioStatus = results.length ? results.length + ' results' : 'No accessible audio found. Try another source or search.';
            }
            catch (e) {
                if (seq === this.audioSeq)
                    this.audioStatus = 'Source unavailable in this browser. Try another source.';
            }
        },
        /* Application icon rendering and audio presets */
        appIcon(a) {
            let paths = {
                'Listen': 'M3 14v-3a9 9 0 0 1 18 0v3M3 14h4v7H5a2 2 0 0 1-2-2zM21 14h-4v7h2a2 2 0 0 0 2-2z',
                'App Store': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
                'Files': 'M3 7h7l2 2h9v11H3z',
                'Camera': 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
                'Notes': 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
                'Calendar': 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',
                'Calculator': 'M5 3h14v18H5zM8 7h8M8 12h1m6 0h1m-8 4h1m6 0h1',
                'Web search': 'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
                'Settings': 'M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M6 18l2-2m8-8 2-2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
                'Games': 'M6 8h12l3 9-3 2-4-4h-4l-4 4-3-2zM7 11v4m-2-2h4m7 0h1m2 2h1'
            };
            Object.assign(paths, {
                'Clock': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l4 2',
                'Gallery': 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
                'Podcasts': 'M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4m-2 3h4l-1 7h-2zM6 16a8 8 0 1 1 12 0',
                'Permaculture': 'M12 21V11M12 15C3 15 3 5 3 5s9 0 9 10M12 12c0-8 9-9 9-9s0 9-9 9',
                'Plant identification': 'M12 21V11M12 15C3 15 3 5 3 5s9 0 9 10M12 12c0-8 9-9 9-9s0 9-9 9',
                'Philosophy': 'M12 5v15M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2z'
            });
            let p = paths[a.name] || 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5';
            return p ? '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + p + '"/></svg>' : String(a.icon || '◇').replace(/[&<>]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
        },
        musicSearchOpen: false,
        musicAddOpen: false,
        musicPlaying: false,
        musicMessage: '',
        musicPresets: [{ "name": "Ambient relaxation", "icon": "water", "url": "https://www.orangefreesounds.com/wp-content/uploads/2022/02/Relaxation-ambient-music.mp3" }, { "name": "Inner peace", "icon": "moon", "url": "https://www.orangefreesounds.com/wp-content/uploads/2016/02/Meditation-music-free.mp3" }],
        /* Wallpaper contrast and playback controls */
        get wallTextLight() {
            if (this.prefs.custom)
                return !(this.photoLight ?? false);
            if (this.wall === 'earth')
                return false;
            if (this.wall === 'solid') {
                let v = this.prefs.solid || '#263d32';
                return .299 * parseInt(v.slice(1, 3), 16) + .587 * parseInt(v.slice(3, 5), 16) + .114 * parseInt(v.slice(5, 7), 16) < 145;
            }
            return true;
        },
        positionWall(e) {
            let r = e.currentTarget.getBoundingClientRect();
            this.prefs.posX = Math.round(Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)));
            this.prefs.posY = Math.round(Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100)));
            this.save();
        },
        toggleMusic() {
            let a = this.$refs.nativeMusic;
            if (this.directAudio && a) {
                if (a.paused)
                    a.play().catch(() => this.musicMessage = 'Playback unavailable');
                else
                    a.pause();
            }
            else
                this.playMedia(this.musicPresets.find(m => m.name === 'Inner peace'));
        },
        stopMusic() {
            let a = this.$refs.nativeMusic;
            if (a) {
                a.pause();
                a.removeAttribute('src');
                a.load();
            }
            this.directAudio = '';
            this.playingName = '';
            this.musicPlaying = false;
            this.musicMessage = '';
        },
        /* Collections and media library */
        collection: '',
        mediaQuery: '',
        mediaProvider: 'YouTube Music',
        mediaName: '',
        mediaUrl: '',
        mediaError: '',
        savedMedia: [{ name: 'My relaxation music', url: 'https://youtu.be/7OvMXwjEpIk?is=_G6G_oF0As0S2aXp' }],
        mediaEmbed: '',
        get collectionApps() {
            return this.apps.filter(a => a.id !== 'v26:Games' && (this.collection === 'Games' ? a.category === 'Games' : a.category === this.collection));
        },
        showCollection(n) {
            this.collection = n;
            this.screen = 'collection';
        },
        openMedia() {
            this.screen = 'music';
        },
        mediaSearch() {
            let q = encodeURIComponent(this.mediaQuery.trim());
            if (!q)
                return;
            window.open(({
                'YouTube Music': 'https://music.youtube.com/search?q=',
                YouTube: 'https://www.youtube.com/results?search_query=',
                Vimeo: 'https://vimeo.com/search?q=',
                Archive: 'https://archive.org/search?query=',
                'Miracle Sound': 'https://www.google.com/search?q=The+Miracle+Sound+'
            })[this.mediaProvider] + q, '_blank', 'noopener,noreferrer');
        },
        saveMedia() {
            let u = this.validUrl(this.mediaUrl.trim());
            if (!u) {
                this.mediaError = 'Enter a valid web link';
                return;
            }
            this.savedMedia.push({ name: this.mediaName.trim() || u, url: u });
            this.mediaName = this.mediaUrl = this.mediaError = '';
            this.saveMediaList();
        },
        saveMediaList() {
            try {
                localStorage.setItem('boost-media-v32', JSON.stringify(this.savedMedia));
            }
            catch (e) {
                this.mediaError = 'Storage unavailable';
            }
        },
        playingName: '',
        playingUrl: '',
        directAudio: '',
        playMedia(m) {
            this.stopMusic();
            this.currentMedia = { ...m };
            this.playingName = m.name;
            this.playingUrl = m.page || m.url;
            if (m.stream || /\.(mp3|ogg|wav|m4a|aac|flac)(\?|$)/i.test(m.url)) {
                this.directAudio = m.url;
                let a = this.$refs.nativeMusic;
                a.src = m.url;
                a.play().catch(() => this.musicMessage = 'Unable to play this stream. Try another track or open externally.');
            }
            else
                this.musicMessage = 'This provider requires external playback. Use ↗ to open it.';
        },
        /* Ambient sound generation and controls */
        ambient: false,
        ambientKind: 'Forest rain',
        ambientVolume: 0.35,
        ambientMinutes: 0,
        ambientUntil: 0,
        ambientError: '',
        get ambientRemaining() {
            return this.ambientUntil ? Math.max(0, Math.ceil((this.ambientUntil - Date.now()) / 60000)) : 0;
        },
        stopAmbient() {
            for (let n of sources) {
                try {
                    n.stop();
                }
                catch (e) { }
            }
            sources = [];
            if (audio) {
                audio.close().catch(() => { });
                audio = null;
            }
            master = null;
            this.ambient = false;
            this.ambientUntil = 0;
        },
        async playAmbient() {
            if (this.ambient) {
                this.stopAmbient();
                return;
            }
            try {
                audio = new (window.AudioContext || window.webkitAudioContext)();
                await audio.resume();
                master = audio.createGain();
                master.gain.value = this.ambientVolume * .45;
                master.connect(audio.destination);
                let b = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate), d = b.getChannelData(0), last = 0;
                for (let i = 0; i < d.length; i++) {
                    last = (last + 0.025 * (Math.random() * 2 - 1)) / 1.025;
                    d[i] = this.ambientKind === 'Forest rain' ? (Math.random() * 2 - 1) * .3 + last * 2 : last * 5;
                }
                let s = audio.createBufferSource();
                s.buffer = b;
                s.loop = true;
                let f = audio.createBiquadFilter();
                f.type = 'lowpass';
                f.frequency.value = this.ambientKind === 'Forest rain' ? 3800 : this.ambientKind === 'Ocean waves' ? 650 : 1100;
                s.connect(f);
                f.connect(master);
                s.start();
                sources.push(s);
                if (this.ambientKind !== 'Forest rain') {
                    let o = audio.createOscillator(), g = audio.createGain();
                    o.frequency.value = this.ambientKind === 'Ocean waves' ? .12 : .24;
                    g.gain.value = 250;
                    o.connect(g);
                    g.connect(f.frequency);
                    o.start();
                    sources.push(o);
                }
                this.ambient = true;
                this.ambientUntil = this.ambientMinutes ? Date.now() + this.ambientMinutes * 60000 : 0;
                this.ambientError = '';
            }
            catch (e) {
                this.stopAmbient();
                this.ambientError = 'Audio unavailable in this browser.';
            }
        },
        setAmbientVolume() {
            if (master)
                master.gain.value = this.ambientVolume * .45;
        },
        async selectAmbient(v) {
            let was = this.ambient;
            this.stopAmbient();
            this.ambientKind = v;
            if (was)
                await this.playAmbient();
        },
        /* Purpose-based discovery and appearance preferences */
        purposeGroups: [
            ['Mindfulness', 'Health & wellness|meditation|journal|notes'],
            ['Nature', 'Environment & sustainability|weather|wildlife|maps|plant'],
            ['Self-reliance', 'Utilities|emergency|survival|navigation|food'],
            ['Learning', 'Education|books|reference|knowledge'],
            ['Compassion', 'vegan|animal|nutrition|femscape|parenting'],
            ['Sustainability', 'environment|sustainability|ecosia|garden|ecology'],
            ['Creativity', 'Art & design|Photography|Video|Music & audio'],
            ['Development', 'Development|code|programming']
        ],
        purpose: '',
        formatPaths: {
            "bold": "M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z",
            "italic": "M10 4h8M6 20h8M14 4l-4 16",
            "underline": "M6 4v9a6 6 0 0 0 12 0V4M5 21h14",
            "formatBlock": "M5 5v14M19 5v14M5 12h14",
            "insertUnorderedList": "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1",
            "insertOrderedList": "M9 6h11M9 12h11M9 18h11M3 4h2v4M3 11h3l-3 3h3M3 17h3v4H3",
            "indent": "M10 5h10M10 12h10M10 19h10M3 8l4 4-4 4",
            "outdent": "M10 5h10M10 12h10M10 19h10M7 8l-4 4 4 4",
            "undo": "M9 5l-5 5 5 5M4 10h10a6 6 0 0 1 0 12",
            "redo": "M15 5l5 5-5 5M20 10H10a6 6 0 0 0 0 12"
        },
        applySpace(kind) {
            if (!this.prefs.spaceBackup)
                this.prefs.spaceBackup = { fav: [...this.fav], wall: this.wall, custom: this.prefs.custom };
            let cats = { Zen: ['Health & wellness', 'Environment & sustainability', 'Music & audio'], Creative: ['Art & design', 'Photography', 'Video'], Developer: ['Development', 'Utilities'] }[kind];
            this.wall = kind === 'Zen' ? 'forest' : kind === 'Creative' ? 'violet' : 'midnight';
            this.prefs.custom = '';
            this.fav = this.apps.filter(a => cats.includes(a.category) || [
                'Settings',
                'App Store',
                'Notes',
                'Web search'
            ].includes(a.name)).slice(0, 12).map(a => a.name);
            this.save();
        },
        restoreSpace() {
            let b = this.prefs.spaceBackup;
            if (!b)
                return;
            this.fav = b.fav.filter(n => this.apps.some(a => a.name === n));
            this.wall = b.wall;
            this.prefs.custom = b.custom;
            delete this.prefs.spaceBackup;
            this.save();
        },
        /* Wallpaper sources, adaptive colors and motion */
        wallSource: "Openverse",
        photoLight: null,
        photoSeen: null,
        wallError: "",
        motionStatus: "",
        systemLight: matchMedia("(prefers-color-scheme: light)").matches,
        get wallpaperCSS() {
            return this.prefs.custom ? "url(" + JSON.stringify(this.prefs.custom) + ")" : "none";
        },
        motionX: 0,
        motionY: 0,
        measureWallpaper(url) {
            if (this.photoSeen === url)
                return;
            this.photoSeen = url;
            this.photoLight = null;
            if (!url)
                return;
            let im = new Image();
            if (!url.startsWith('data:'))
                im.crossOrigin = 'anonymous';
            im.onload = () => {
                if (this.photoSeen !== url)
                    return;
                try {
                    let cv = document.createElement('canvas');
                    cv.width = cv.height = 24;
                    let ctx = cv.getContext('2d');
                    ctx.drawImage(im, 0, 0, 24, 24);
                    let d = ctx.getImageData(0, 0, 24, 24).data, sum = 0;
                    for (let i = 0; i < d.length; i += 4)
                        sum += .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
                    this.photoLight = sum / (d.length / 4) > 145;
                }
                catch (e) { }
            };
            im.src = url;
        },
        get lightUI() {
            if (this.prefs.mode === 'light')
                return true;
            if (this.prefs.mode === 'dark')
                return false;
            if (this.prefs.custom)
                return this.photoLight ?? true;
            if (this.wall === 'solid') {
                let v = this.prefs.solid || '#263d32';
                return parseInt(v.slice(1, 3), 16) * .299 + parseInt(v.slice(3, 5), 16) * .587 + parseInt(v.slice(5, 7), 16) * .114 > 145;
            }
            return this.systemLight;
        },
        async toggleMotion() {
            if (this.prefs.motion) {
                this.prefs.motion = false;
                this.motionX = this.motionY = 0;
                this.motionStatus = 'Off';
                this.save();
                return;
            }
            try {
                if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function' && await DeviceOrientationEvent.requestPermission() !== 'granted') {
                    this.motionStatus = 'Motion permission denied';
                    return;
                }
                this.prefs.motion = true;
                this.motionStatus = 'Waiting for tilt · desktop pointer supported';
                this.save();
            }
            catch (e) {
                this.motionStatus = 'Motion permission unavailable';
            }
        },
        /* Store navigation and filtering */
        marketTab: 'All',
        marketCategory: 'All',
        marketAlternative: '',
        marketNoAccount: false,
        get marketCategories() {
            return [...new Set(this.catalog.filter(a => a.availability === 'Browser').map(a => a.category))].sort();
        },
        get marketApps() {
            let q = this.storeQuery.trim().toLowerCase();
            let seen = new Set();
            return this.catalog.filter(a => {
                if (a.availability !== 'Browser' || !a.url || seen.has(a.name.toLowerCase()))
                    return false;
                seen.add(a.name.toLowerCase());
                let groups = this.alternatives.filter(g => g[1].includes(a.name)).map(g => g[0]);
                let hay = [
                    a.name,
                    a.category,
                    a.subcategory,
                    a.description,
                    a.developer,
                    ...groups
                ].join(' ').toLowerCase();
                let terms = this.purposeGroups.find(g => g[0] === this.purpose)?.[1].toLowerCase().split('|');
                if (!q && terms && !terms.some(t => hay.includes(t)))
                    return false;
                return (!q || q.split(/\s+/).every(w => hay.includes(w))) && (!this.marketNoAccount || a.account === 'No account') && (this.marketTab !== 'My apps' || this.installed(a)) && (q || this.marketTab !== 'Categories' || this.marketCategory === 'All' || a.category === this.marketCategory) && (q || this.marketTab !== 'Alternatives' || (this.marketAlternative ? groups.includes(this.marketAlternative) : groups.length));
            }).sort((a, b) => a.name.localeCompare(b.name));
        },
        /* Legacy tool state and wallpaper search */
        taskFilter: 'All',
        taskColor: '#b6e8d0',
        wallQuery: '',
        wallResults: [],
        wallStatus: '',
        cameraFloating: false,
        cameraMode: 'photo',
        facing: 'environment',
        recording: false,
        recorder: null,
        wallPage: 0,
        wallMore: false,
        wallBusy: false,
        wallSeq: 0,
        clearWalls(clear = true) {
            if (clear)
                this.wallQuery = '';
            this.wallSeq++;
            this.wallResults = [];
            this.wallPage = 0;
            this.wallMore = false;
            this.wallBusy = false;
            this.wallStatus = '';
        },
        async findWalls(more = false) {
            if (!this.wallQuery.trim()) {
                this.clearWalls();
                return;
            }
            if (this.wallBusy)
                return;
            if (!more)
                this.clearWalls(false);
            let seq = ++this.wallSeq;
            this.wallBusy = true;
            this.wallStatus = 'Searching…';
            try {
                if (this.wallSource === 'Wikimedia Commons')
                    throw Error();
                let r = await fetch('https://api.openverse.org/v1/images/?page_size=24&page=' + (this.wallPage + 1) + '&q=' + encodeURIComponent(this.wallQuery.trim()) + '&license_type=commercial,modification');
                if (!r.ok)
                    throw Error();
                let data = await r.json();
                if (seq !== this.wallSeq)
                    return;
                this.wallPage++;
                this.wallResults = [...this.wallResults, ...data.results.filter(w => /^https:\/\//.test(w.url) && !this.wallResults.some(a => a.id === w.id))];
                this.wallMore = this.wallPage < data.page_count;
                this.wallStatus = this.wallResults.length ? 'Choose an image · attribution below' : 'No images found';
            }
            catch (e) {
                if (seq === this.wallSeq) {
                    try {
                        let u = 'https://commons.wikimedia.org/w/api.php?origin=*&action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=24&gsroffset=' + this.wallPage * 24 + '&gsrsearch=' + encodeURIComponent(this.wallQuery + ' filetype:bitmap') + '&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=400';
                        let res = await fetch(u);
                        if (!res.ok)
                            throw Error();
                        let d = await res.json();
                        if (seq !== this.wallSeq)
                            return;
                        let rows = Object.values(d.query?.pages || {}).filter(p => p.imageinfo?.[0]?.thumburl).map(p => {
                            let i = p.imageinfo[0];
                            return {
                                id: 'commons-' + p.pageid,
                                title: p.title,
                                url: i.url,
                                thumbnail: i.thumburl,
                                foreign_landing_url: i.descriptionurl,
                                creator: 'Wikimedia Commons',
                                license: i.extmetadata?.LicenseShortName?.value || 'See source'
                            };
                        });
                        this.wallResults = [...this.wallResults, ...rows.filter(w => !this.wallResults.some(a => a.id === w.id))];
                        this.wallPage++;
                        this.wallMore = !!d.continue;
                        this.wallStatus = rows.length ? (this.wallSource === 'Openverse' ? 'Openverse unavailable · Wikimedia Commons fallback' : 'Wikimedia Commons · check source attribution') : 'No images found';
                    }
                    catch (e) {
                        this.wallStatus = 'Image search blocked or unavailable. Browse Commons using the link below.';
                    }
                }
            }
            finally {
                if (seq === this.wallSeq)
                    this.wallBusy = false;
            }
        },
        /* Camera controls and recording */
        async pictureInPicture() {
            try {
                let v = document.querySelector("#boost-camera");
                if (document.pictureInPictureElement)
                    await document.exitPictureInPicture();
                else
                    await v.requestPictureInPicture();
            }
            catch (e) {
                this.error = "Picture-in-picture is not supported or camera is not active.";
            }
        },
        stopCamera() {
            this.cameraRequest++;
            if (document.pictureInPictureElement?.id === "boost-camera") document.exitPictureInPicture().catch(() => {});
            if (this.recording)
                this.toggleRecord();
            this.cameraStream?.getTracks().forEach(t => t.stop());
            this.cameraStream = null;
        },
        flipCamera() {
            if (this.recording)
                return;
            this.stopCamera();
            this.facing = this.facing === 'environment' ? 'user' : 'environment';
            this.startCamera();
        },
        toggleRecord() {
            if (this.recording) {
                this.recorder.stop();
                this.recording = false;
                return;
            }
            if (!this.cameraStream || !window.MediaRecorder) {
                this.error = 'Enable camera first; recording requires browser support.';
                return;
            }
            try {
                let r = new MediaRecorder(this.cameraStream), chunks = [];
                r.ondataavailable = e => {
                    if (e.data.size)
                        chunks.push(e.data);
                };
                r.onstop = () => {
                    let b = new Blob(chunks, { type: r.mimeType }), u = URL.createObjectURL(b), a = document.createElement('a');
                    a.href = u;
                    a.download = 'boost-video-' + Date.now() + (r.mimeType.includes('mp4') ? '.mp4' : '.webm');
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(u), 30000);
                };
                r.start();
                this.recorder = r;
                this.recording = true;
                this.error = '';
            }
            catch (e) {
                this.error = 'Recording unavailable';
            }
        },
        /* Calculator state and expression evaluation */
        expression: '',
        answer: '',
        scientific: false,
        calcHistory: [],
        calcHistoryOpen: false,
        calcKey(k) {
            if (k === 'AC') {
                this.expression = this.answer = '';
                return;
            }
            if (k === '⌫') {
                this.expression = this.expression.slice(0, -1);
                this.answer = '';
                return;
            }
            if ([
                '=',
                '√',
                'x²',
                '1/x',
                '±',
                '%'
            ].includes(k)) {
                try {
                    let v = this.evalCalc(this.answer || this.expression);
                    if (k === '√')
                        v = Math.sqrt(v);
                    if (k === 'x²')
                        v *= v;
                    if (k === '1/x')
                        v = 1 / v;
                    if (k === '±')
                        v = -v;
                    if (k === '%')
                        v /= 100;
                    if (!Number.isFinite(v))
                        throw Error();
                    let s = String(+v.toPrecision(12));
                    this.calcHistory.unshift(this.expression + ' ' + k + ' ' + s);
                    this.answer = s;
                    this.expression = s;
                }
                catch (e) {
                    this.answer = 'Error';
                }
                return;
            }
            if (this.answer) {
                if (!'+−×÷'.includes(k))
                    this.expression = '';
                this.answer = '';
            }
            this.expression += k;
        },
        evalCalc(s) {
            let tokens = s.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').match(/\d*\.?\d+(?:e[+-]?\d+)?|[+*/-]/gi) || [];
            let i = 0;
            function num() {
                let sign = 1;
                while (tokens[i] === '-' || tokens[i] === '+') {
                    if (tokens[i++] === '-')
                        sign *= -1;
                }
                let n = Number(tokens[i++]);
                if (!Number.isFinite(n))
                    throw Error();
                return sign * n;
            }
            function term() {
                let n = num();
                while (['*', '/'].includes(tokens[i])) {
                    let op = tokens[i++], v = num();
                    n = op === '*' ? n * v : n / v;
                }
                return n;
            }
            let n = term();
            while (['+', '-'].includes(tokens[i])) {
                let op = tokens[i++], v = term();
                n = op === '+' ? n + v : n - v;
            }
            if (i !== tokens.length)
                throw Error();
            return n;
        },
        /* Notes and rich-text editing */
        notes: [],
        noteId: null,
        noteQuery: '',
        get currentNote() {
            return this.notes.find(n => n.id === this.noteId);
        },
        get filteredNotes() {
            return this.notes.filter(n => (n.title + ' ' + this.plain(n.body)).toLowerCase().includes(this.noteQuery.toLowerCase())).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
        },
        plain(s) {
            let d = document.createElement('div');
            d.innerHTML = s;
            return d.textContent;
        },
        newNote() {
            let n = {
                id: Date.now(),
                title: '',
                body: '',
                updated: Date.now(),
                pinned: false
            };
            this.notes.push(n);
            this.noteId = n.id;
            this.saveNotes();
        },
        selectNote(n) {
            this.noteId = n.id;
        },
        saveNotes() {
            if (this.currentNote)
                this.currentNote.updated = Date.now();
            try {
                localStorage.setItem('boost-rich-notes', JSON.stringify(this.notes));
            }
            catch (e) {
                this.error = 'Notes storage unavailable';
            }
        },
        formatNote(f) {
            document.querySelector('#rich-note')?.focus();
            document.execCommand(f[0], false, f[2] || null);
            this.currentNote.body = document.querySelector('#rich-note').innerHTML;
            this.saveNotes();
        },
        /* Clock, alarms, stopwatch and timer */
        clockTab: 'World clock',
        now: Date.now(),
        world: ['America/Chicago', 'Europe/London', 'Asia/Tokyo'],
        zone: 'America/New_York',
        zones: Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [
            'America/Chicago',
            'America/New_York',
            'America/Los_Angeles',
            'Europe/London',
            'Asia/Tokyo',
            'Australia/Sydney'
        ],
        alarms: [],
        alarmTime: '07:00',
        alarmSeen: '',
        clockAlert: '',
        stopStart: 0,
        stopElapsed: 0,
        laps: [],
        timerMinutes: 5,
        timerLeft: 300000,
        timerEnd: 0,
        duration(ms, f = false) {
            let s = Math.floor(Math.max(0, ms) / 1000);
            return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(x => String(x).padStart(2, '0')).join(':') + (f ? '.' + String(Math.floor(ms % 1000 / 10)).padStart(2, '0') : '');
        },
        saveClock() {
            try {
                localStorage.setItem('boost-clock', JSON.stringify({ world: this.world, alarms: this.alarms }));
            }
            catch (e) { }
        },
        ring(msg) {
            this.clockAlert = msg;
            try {
                let a = new AudioContext(), o = a.createOscillator(), g = a.createGain();
                o.connect(g);
                g.connect(a.destination);
                g.gain.value = .12;
                o.frequency.value = 660;
                o.start();
                o.stop(a.currentTime + 1);
                o.onended = () => a.close();
            }
            catch (e) { }
        },
        clockTick() {
            this.now = Date.now();
            if (this.timerEnd && this.now >= this.timerEnd) {
                this.timerEnd = 0;
                this.timerLeft = 0;
                this.ring('Timer finished');
            }
            let d = new Date(), s = [d.getHours(), d.getMinutes()].map(x => String(x).padStart(2, '0')).join(':'), key = d.toDateString() + s;
            if (this.alarmSeen !== key && this.alarms.some(a => a.on && a.time === s)) {
                this.alarmSeen = key;
                this.ring('Alarm · ' + s);
            }
        },
        /* Weather forecast and network refresh */
        forecast: null,
        get forecastHours() {
            if (!this.forecast)
                return [];
            let h = this.forecast.hourly.time, idx = h.findIndex(t => t >= this.forecast.current.time.slice(0, 13) + ':00');
            return Array.from({ length: Math.min(24, h.length - Math.max(0, idx)) }, (_, i) => Math.max(0, idx) + i);
        },
        weatherGlyph(k) {
            return k === 0 ? '☀' : k < 4 ? '⛅' : k < 50 ? '≋' : k >= 95 ? 'ϟ' : k >= 71 && k <= 77 || k >= 85 && k <= 86 ? '❄' : '☂';
        },
        weatherName(k) {
            return k === 0 ? 'Clear skies' : k < 4 ? 'Partly cloudy' : k < 50 ? 'Fog' : k >= 95 ? 'Thunderstorms' : k >= 71 && k <= 77 || k >= 85 && k <= 86 ? 'Snow' : 'Rain';
        },
        get weatherMetrics() {
            let w = this.forecast.current, d = this.forecast.daily, u = this.forecast.current_units;
            return [
                ['Feels like', Math.round(w.apparent_temperature) + '°'],
                ['Humidity', w.relative_humidity_2m + '%'],
                ['Wind', w.wind_speed_10m + ' ' + u.wind_speed_10m],
                ['Sunrise', d.sunrise[0].slice(11)],
                ['Sunset', d.sunset[0].slice(11)]
            ];
        },
        async refreshWeather() {
            let p = this.prefs.place;
            if (!p)
                return;
            let seq = ++this.weatherSeq;
            this.weatherStatus = 'Updating weather…';
            try {
                let r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + p.latitude + '&longitude=' + p.longitude + '&current=temperature_2m,weather_code,is_day,apparent_temperature,relative_humidity_2m,wind_speed_10m&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=7&temperature_unit=' + this.prefs.unit);
                if (!r.ok)
                    throw Error();
                let f = await r.json();
                if (seq !== this.weatherSeq)
                    return;
                this.forecast = f;
                this.weatherTemp = Math.round(f.current.temperature_2m) + '°';
                this.weatherIcon = this.weatherGlyph(f.current.weather_code);
                this.weatherLabel = p.name;
                this.weatherStatus = 'Updated ' + new Date().toLocaleTimeString() + ' · Open-Meteo';
            }
            catch (e) {
                if (seq !== this.weatherSeq)
                    return;
                this.forecast = null;
                this.weatherTemp = '—';
                this.weatherStatus = 'Weather unavailable. Try again.';
            }
        },
        /* Navigation and built-in tool state */
        screen: 'home',
        tool: '',
        toolBack: 'home',
        note: '',
        taskText: '',
        tasks: [],
        contacts: [],
        contactName: '',
        contactValue: '',
        calcA: '',
        calcB: '',
        calcOp: '+',
        calcResult: '',
        selectedDay: '',
        events: [],
        eventTitle: '',
        eventTime: '',
        eventNote: '',
        eventId: null,
        dayKey(d) {
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        },
        calendarKey(d) {
            return this.dayKey(new Date(this.monthDate.getFullYear(), this.monthDate.getMonth(), d));
        },
        saveEvents() {
            try {
                localStorage.setItem('boost-events', JSON.stringify(this.events));
            }
            catch (e) {
                this.error = 'Unable to save events';
            }
        },
        editEvent(e) {
            this.eventId = e.id;
            this.eventTitle = e.title;
            this.eventTime = e.time;
            this.eventNote = e.note;
        },
        saveEvent() {
            if (!this.eventTitle.trim())
                return;
            let e = {
                id: this.eventId || Date.now(),
                day: this.selectedDay,
                title: this.eventTitle.trim(),
                time: this.eventTime,
                note: this.eventNote
            };
            this.events = [...this.events.filter(a => a.id !== e.id), e];
            this.saveEvents();
            this.eventId = null;
            this.eventTitle = this.eventTime = this.eventNote = '';
        },
        monthOffset: 0,
        media: [],
        cameraStream: null,
        searchText: '',
        searchEngine: 'Ecosia',
        searchWeb() {
            if (!this.searchText.trim())
                return;
            let urls = { SearXNG: 'https://searx.be/search?q=', Ecosia: 'https://www.ecosia.org/search?q=', DuckDuckGo: 'https://duckduckgo.com/?q=' };
            window.open(urls[this.searchEngine] + encodeURIComponent(this.searchText), '_blank', 'noopener,noreferrer');
        },
        timerSeconds: 0,
        timerRunning: false,
        launchTool(t) {
            if (t === 'soundscape' || t === 'music') {
                this.openMedia();
                return;
            }
            let web = {
                "calculator": "https://www.desmos.com/scientific",
                "clock": "https://time.is/",
                "notes": "https://stackedit.io/app",
                
                "weather": "https://www.yr.no/en",
                "web-search": "https://www.ecosia.org/",
                "files": "https://file.pizza/"
            };
            if (web[t]) {
                window.open(web[t], '_blank', 'noopener,noreferrer');
                return;
            }
            if (t === 'soundscape') {
                this.toolBack = this.screen;
                this.tool = t;
                this.screen = 'tool';
                return;
            }
            if (t === 'settings' || t === 'app-store') {
                this.screen = t === 'settings' ? 'settings' : 'store';
                return;
            }
            this.toolBack = this.screen;
            this.tool = t;
            this.screen = 'tool';
            if (t === 'camera') {
                this.error = '';
                this.$nextTick(() => this.startCamera());
            }
            if (t === 'weather')
                this.refreshWeather();
            if (t === 'notes')
                this.noteId = null;
            try {
                this.note = localStorage.getItem('boost-note') || '';
                this.tasks = JSON.parse(localStorage.getItem('boost-tasks') || '[]');
                this.contacts = JSON.parse(localStorage.getItem('boost-contacts') || '[]');
            }
            catch (e) { }
        },
        closeTool() {
            this.cameraFloating = false;
            this.stopCamera();
            this.media.forEach(m => URL.revokeObjectURL(m.url));
            this.media = [];
            this.screen = this.toolBack;
            this.tool = '';
        },
        persistTools() {
            try {
                localStorage.setItem('boost-note', this.note);
                localStorage.setItem('boost-tasks', JSON.stringify(this.tasks));
                localStorage.setItem('boost-contacts', JSON.stringify(this.contacts));
            }
            catch (e) { }
        },
        calculate() {
            let a = Number(this.calcA), b = Number(this.calcB);
            this.calcResult = this.calcOp === '+' ? a + b : this.calcOp === '−' ? a - b : this.calcOp === '×' ? a * b : b === 0 ? 'Cannot divide by zero' : a / b;
        },
        get monthDate() {
            return new Date(new Date().getFullYear(), new Date().getMonth() + this.monthOffset, 1);
        },
        get monthDays() {
            let d = this.monthDate;
            return [...Array(d.getDay()).fill(''), ...Array.from({ length: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() }, (_, i) => i + 1)];
        },
        loadMedia(e) {
            this.media.forEach(m => URL.revokeObjectURL(m.url));
            this.media = Array.from(e.target.files).map(f => ({ name: f.name, type: f.type, url: URL.createObjectURL(f) }));
        },
        cameraRequest: 0,
        async startCamera() {
            const request = ++this.cameraRequest;
            this.error = '';
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: this.facing } });
                if (request !== this.cameraRequest || this.screen !== 'tool' || this.tool !== 'camera') {
                    stream.getTracks().forEach(t => t.stop());
                    return;
                }
                this.cameraStream = stream;
                this.$nextTick(() => {
                    let v = document.querySelector('#boost-camera');
                    if (v)
                        v.srcObject = this.cameraStream;
                });
            }
            catch (e) {
                this.error = 'Camera permission or secure context required.';
            }
        },
        capture() {
            let v = document.querySelector('#boost-camera');
            if (!v?.videoWidth)
                return;
            let c = document.createElement('canvas');
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            c.getContext('2d').drawImage(v, 0, 0);
            let a = document.createElement('a');
            a.href = c.toDataURL();
            a.download = 'boost-photo.png';
            a.click();
        },
        /* Persistent preferences and launcher state */
        prefs: {
            layout: "classic",
            desktopLayout: "right",
            appsSide: "right",
            splitRatio: 55,
            weatherSize: 22,
            material: "full-glass",
            edgeToEdge: true,
            showClock: true,
            showMessage: true,
            showMusic: true,
            showCollections: true,
            showStatus: true,
            animateWall: true,
            fit: "cover",
            zoom: 100,
            posX: 50,
            posY: 50,
            mode: "adaptive",
            motion: false,
            overlay: false,
            desktopSplit: true,
            solid: '#263d32',
            shade: 0.65,
            appView: 'Alphabetical',
            accent: '#dce4c9',
            density: 48,
            clockSize: 60,
            icons: true,
            side: 'right',
            hour24: false,
            greeting: true,
            date: true,
            weather: true,
            unit: 'fahrenheit',
            custom: '',
            place: { name: "Chicago, IL", latitude: 41.8781, longitude: -87.6298 }
        },
        cityQuery: '',
        places: [],
        weatherTemp: '—',
        weatherIcon: '☁',
        weatherLabel: 'Chicago, IL',
        weatherStatus: 'Choose a city or use your location.',
        weatherSeq: 0,
        wall: 'solid',
        fav: [
            "App Store",
            "Files",
            "Camera",
            "Notes",
            "Calendar",
            "Calculator",
            "Web search",
            "Settings"
        ],
        query: '',
        active: 'All',
        drag: false,
        index: 0,
        swipe: 0,
        opened: null,
        editor: null,
        error: '',
        hold: null,
        held: false,
        origin: null,
        icons: [
            "\u2709",
            "\u25c9",
            "\u25f7",
            "\u266b",
            "\u2733",
            "\u25ce",
            "\u25a6",
            "\u25b3",
            "\u2740",
            "\u2316",
            "\u25a4",
            "\u25b7",
            "\u2600",
            "\u2699",
            "\u2605",
            "\u2661",
            "\u2615",
            "\u270e",
            "\u2667",
            "\u25b1",
            "\ud83c\udfe0",
            "\ud83d\udcf7",
            "\ud83c\udfa8",
            "\ud83d\udd8c\ufe0f",
            "\ud83d\udd8d\ufe0f",
            "\ud83d\udcdd",
            "\ud83d\udcda",
            "\ud83d\udcd6",
            "\ud83d\udcc5",
            "\u23f0",
            "\u23f1\ufe0f",
            "\ud83e\uddee",
            "\ud83d\udcbb",
            "\u2328\ufe0f",
            "\ud83d\udda5\ufe0f",
            "\ud83d\udcf1",
            "\ud83c\udf10",
            "\ud83d\udd0d",
            "\ud83d\udd12",
            "\ud83d\udd11",
            "\ud83d\udcc1",
            "\ud83d\udcc2",
            "\ud83d\udcce",
            "\ud83d\udccc",
            "\ud83d\udccd",
            "\ud83d\uddfa\ufe0f",
            "\ud83e\udded",
            "\ud83c\udfb5",
            "\ud83c\udfa7",
            "\ud83c\udfac",
            "\ud83c\udfa5",
            "\ud83c\udfae",
            "\ud83d\udd79\ufe0f",
            "\u265f\ufe0f",
            "\ud83e\udde9",
            "\ud83c\udfb2",
            "\ud83c\udf31",
            "\ud83c\udf3f",
            "\ud83c\udf43",
            "\ud83c\udf33",
            "\ud83c\udf3b",
            "\ud83c\udf19",
            "\u2601\ufe0f",
            "\ud83c\udf08",
            "\ud83d\udd25",
            "\ud83d\udca7",
            "\ud83e\uddd8",
            "\ud83d\udd4a\ufe0f",
            "\u2764\ufe0f",
            "\ud83d\udc9a",
            "\ud83e\udde0",
            "\ud83d\udca1",
            "\u26a1",
            "\ud83d\udd27",
            "\ud83d\udee0\ufe0f",
            "\u2696\ufe0f",
            "\ud83d\udcb0",
            "\ud83d\udcca",
            "\ud83d\udcc8",
            "\ud83d\uded2",
            "\ud83d\udeb2",
            "\ud83d\ude97",
            "\u2708\ufe0f",
            "\ud83c\udfc3",
            "\ud83e\udd57",
            "\ud83c\udf4e",
            "\ud83c\udf75",
            "\ud83d\udc3e",
            "\ud83d\udc08",
            "\ud83d\udc15",
            "\ud83e\udd8b",
            "\ud83c\udf0d",
            "\u267b\ufe0f",
            "\ud83c\udfd4\ufe0f",
            "\ud83c\udfd6\ufe0f",
            "\ud83c\udfaf",
            "\ud83c\udfc6",
            "\ud83d\udd14",
            "\ud83d\udcac",
            "\ud83d\udc65",
            "\ud83e\uddea",
            "\ud83d\udd2c",
            "\ud83e\uddec",
            "\ud83d\udcd0",
            "\u2702\ufe0f",
            "\ud83e\uddf5",
            "\ud83d\uddbc\ufe0f",
            "\ud83d\uddd1\ufe0f",
            "\u2b50"
        ],
        time: '',
        day: '',
        date: '',
        apps: [
            {
                "id": "boost:calculator",
                "name": "Calculator",
                "category": "Utilities",
                "subcategory": "Calculators",
                "icon": "\u00b1",
                "url": "https://www.desmos.com/scientific",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:clock",
                "name": "Clock",
                "category": "Utilities",
                "subcategory": "Clocks",
                "icon": "\u25f7",
                "url": "https://time.is/",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:calendar",
                "name": "Calendar",
                "category": "Productivity",
                "subcategory": "Calendars",
                "icon": "\u25a6",
                "url": "https://app.tuta.com/",
                "source": "https://github.com/tutao/tutanota",
                "license": "GPL-3.0",
                "developer": "Community",
                "account": "Account required",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Hosted calendar client (free account)"
            },
            {
                "id": "boost:notes",
                "name": "Notes",
                "category": "Productivity",
                "subcategory": "Notes",
                "icon": "\u270e",
                "url": "https://stackedit.io/app",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:tasks",
                "name": "Tasks",
                "category": "Productivity",
                "subcategory": "Tasks",
                "icon": "\u2713",
                "url": "https://app.super-productivity.com/",
                "source": "https://github.com/johannesjo/super-productivity",
                "license": "MIT",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Task management, projects and focus timer"
            },
            {
                "id": "boost:files",
                "name": "Files",
                "category": "Files & storage",
                "subcategory": "File managers",
                "icon": "\u25b1",
                "url": "https://nextcloud.com/",
                "source": "https://github.com/nextcloud/server",
                "license": "AGPL-3.0",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:camera",
                "name": "Camera",
                "category": "Photography",
                "subcategory": "Camera",
                "icon": "\u25ce",
                "url": "boost:camera",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:gallery",
                "name": "Gallery",
                "category": "Photography",
                "subcategory": "Galleries",
                "icon": "\u25a7",
                "url": "https://commons.wikimedia.org/",
                "source": "https://github.com/wikimedia/mediawiki",
                "license": "GPL-2.0-or-later",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Explore freely licensed media on Wikimedia Commons"
            },
            {
                "id": "boost:music",
                "name": "Listen",
                "category": "Music & audio",
                "subcategory": "Audio players",
                "icon": "\u266b",
                "url": "https://www.radio-browser.info/",
                "source": "https://github.com/segler-alex/radiobrowser-api-rust",
                "license": "GPL-3.0",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Discover internet radio stations"
            },
            {
                "id": "boost:videos",
                "name": "Videos",
                "category": "Video",
                "subcategory": "Playback",
                "icon": "\u25b7",
                "url": "https://sepiasearch.org/",
                "source": "https://github.com/Chocobozzz/PeerTube",
                "license": "AGPL-3.0",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Search public PeerTube videos"
            },
            {
                "id": "boost:weather",
                "name": "Weather",
                "category": "Weather",
                "subcategory": "Forecasts",
                "icon": "\u2600",
                "url": "https://www.yr.no/en",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:settings",
                "name": "Settings",
                "category": "System & customization",
                "subcategory": "Themes",
                "icon": "\u2699",
                "url": "boost:settings",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:app-store",
                "name": "App Store",
                "category": "System & customization",
                "subcategory": "App managers",
                "icon": "\u25a6",
                "url": "boost:app-store",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:web-search",
                "name": "Web search",
                "category": "Internet",
                "subcategory": "Search engines",
                "icon": "\u2315",
                "url": "https://www.ecosia.org/",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "openstreetmap/openstreetmap-website",
                "name": "OpenStreetMap",
                "category": "Maps & navigation",
                "icon": "\u2316",
                "url": "https://openstreetmap.org",
                "source": "https://github.com/openstreetmap/openstreetmap-website",
                "license": "GPL-2.0",
                "developer": "openstreetmap",
                "subcategory": "Maps",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Maps \u00b7 Open-source project"
            }
        ],
        catalog: [
            {
                "id": "boost:calculator",
                "name": "Calculator",
                "category": "Utilities",
                "subcategory": "Calculators",
                "icon": "\u00b1",
                "url": "https://www.desmos.com/scientific",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:clock",
                "name": "Clock",
                "category": "Utilities",
                "subcategory": "Clocks",
                "icon": "\u25f7",
                "url": "https://time.is/",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:calendar",
                "name": "Calendar",
                "category": "Productivity",
                "subcategory": "Calendars",
                "icon": "\u25a6",
                "url": "https://app.tuta.com/",
                "source": "https://github.com/tutao/tutanota",
                "license": "GPL-3.0",
                "developer": "Community",
                "account": "Account required",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Hosted calendar client (free account)"
            },
            {
                "id": "boost:notes",
                "name": "Notes",
                "category": "Productivity",
                "subcategory": "Notes",
                "icon": "\u270e",
                "url": "https://stackedit.io/app",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:tasks",
                "name": "Tasks",
                "category": "Productivity",
                "subcategory": "Tasks",
                "icon": "\u2713",
                "url": "https://app.super-productivity.com/",
                "source": "https://github.com/johannesjo/super-productivity",
                "license": "MIT",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Task management, projects and focus timer"
            },
            {
                "id": "boost:files",
                "name": "Files",
                "category": "Files & storage",
                "subcategory": "File managers",
                "icon": "\u25b1",
                "url": "https://nextcloud.com/",
                "source": "https://github.com/nextcloud/server",
                "license": "AGPL-3.0",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:camera",
                "name": "Camera",
                "category": "Photography",
                "subcategory": "Camera",
                "icon": "\u25ce",
                "url": "boost:camera",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:gallery",
                "name": "Gallery",
                "category": "Photography",
                "subcategory": "Galleries",
                "icon": "\u25a7",
                "url": "https://commons.wikimedia.org/",
                "source": "https://github.com/wikimedia/mediawiki",
                "license": "GPL-2.0-or-later",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Explore freely licensed media on Wikimedia Commons"
            },
            {
                "id": "boost:music",
                "name": "Listen",
                "category": "Music & audio",
                "subcategory": "Audio players",
                "icon": "\u266b",
                "url": "https://www.radio-browser.info/",
                "source": "https://github.com/segler-alex/radiobrowser-api-rust",
                "license": "GPL-3.0",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Discover internet radio stations"
            },
            {
                "id": "boost:videos",
                "name": "Videos",
                "category": "Video",
                "subcategory": "Playback",
                "icon": "\u25b7",
                "url": "https://sepiasearch.org/",
                "source": "https://github.com/Chocobozzz/PeerTube",
                "license": "AGPL-3.0",
                "developer": "Community",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Search public PeerTube videos"
            },
            {
                "id": "boost:weather",
                "name": "Weather",
                "category": "Weather",
                "subcategory": "Forecasts",
                "icon": "\u2600",
                "url": "https://www.yr.no/en",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:settings",
                "name": "Settings",
                "category": "System & customization",
                "subcategory": "Themes",
                "icon": "\u2699",
                "url": "boost:settings",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:app-store",
                "name": "App Store",
                "category": "System & customization",
                "subcategory": "App managers",
                "icon": "\u25a6",
                "url": "boost:app-store",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "boost:web-search",
                "name": "Web search",
                "category": "Internet",
                "subcategory": "Search engines",
                "icon": "\u2315",
                "url": "https://www.ecosia.org/",
                "source": "",
                "license": "Bundled",
                "developer": "Boost OS",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Web utility or launcher control"
            },
            {
                "id": "excalidraw/excalidraw",
                "name": "Excalidraw",
                "category": "Productivity",
                "icon": "\u270e",
                "url": "https://excalidraw.com",
                "source": "https://github.com/excalidraw/excalidraw",
                "license": "MIT",
                "developer": "excalidraw",
                "subcategory": "Whiteboards",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Whiteboards \u00b7 Open-source project"
            },
            {
                "id": "penpot/penpot",
                "name": "Penpot",
                "category": "Art & design",
                "icon": "\u25c7",
                "url": "https://design.penpot.app",
                "source": "https://github.com/penpot/penpot",
                "license": "MPL-2.0",
                "developer": "penpot",
                "subcategory": "UI/UX",
                "account": "Account required",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "UI/UX \u00b7 Open-source project"
            },
            {
                "id": "jgraph/drawio",
                "name": "diagrams.net",
                "category": "Development",
                "icon": "\u25a7",
                "url": "https://app.diagrams.net",
                "source": "https://github.com/jgraph/drawio",
                "license": "Apache-2.0",
                "developer": "jgraph",
                "subcategory": "Diagrams",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Diagrams \u00b7 Open-source project"
            },
            {
                "id": "SVG-Edit/svgedit",
                "name": "SVG-Edit",
                "category": "Art & design",
                "icon": "\u270e",
                "url": "https://svgedit.netlify.app/editor/index.html",
                "source": "https://github.com/SVG-Edit/svgedit",
                "license": "MIT",
                "developer": "SVG-Edit",
                "subcategory": "Vector graphics",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Vector graphics \u00b7 Open-source project"
            },
            {
                "id": "viliusle/miniPaint",
                "name": "miniPaint",
                "category": "Photography",
                "icon": "\u25a8",
                "url": "https://viliusle.github.io/miniPaint/",
                "source": "https://github.com/viliusle/miniPaint",
                "license": "MIT",
                "developer": "viliusle",
                "subcategory": "Photo editing",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Photo editing \u00b7 Open-source project"
            },
            {
                "id": "jitsi/jitsi-meet",
                "name": "Jitsi Meet",
                "category": "Communication",
                "icon": "\u25a3",
                "url": "https://meet.jit.si",
                "source": "https://github.com/jitsi/jitsi-meet",
                "license": "Apache-2.0",
                "developer": "jitsi",
                "subcategory": "Video conferencing",
                "account": "Unknown",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Video conferencing \u00b7 Open-source project"
            },
            {
                "id": "element-hq/element-web",
                "name": "Element",
                "category": "Communication",
                "icon": "\u25c9",
                "url": "https://app.element.io",
                "source": "https://github.com/element-hq/element-web",
                "license": "AGPL-3.0",
                "developer": "element-hq",
                "subcategory": "Messaging",
                "account": "Account required",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Messaging \u00b7 Open-source project"
            },
            {
                "id": "cryptpad/cryptpad",
                "name": "CryptPad",
                "category": "Office & documents",
                "icon": "\u25a4",
                "url": "https://cryptpad.fr",
                "source": "https://github.com/cryptpad/cryptpad",
                "license": "AGPL-3.0",
                "developer": "cryptpad",
                "subcategory": "Word processing",
                "account": "Optional account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Word processing \u00b7 Open-source project"
            },
            {
                "id": "standardnotes/app",
                "name": "Standard Notes",
                "category": "Productivity",
                "icon": "\u25a7",
                "url": "https://app.standardnotes.com",
                "source": "https://github.com/standardnotes/app",
                "license": "AGPL-3.0",
                "developer": "standardnotes",
                "subcategory": "Notes",
                "account": "Unknown",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Notes \u00b7 Open-source project"
            },
            {
                "id": "ether/etherpad-lite",
                "name": "Etherpad",
                "category": "Office & documents",
                "icon": "\u270e",
                "url": "https://etherpad.org",
                "source": "https://github.com/ether/etherpad-lite",
                "license": "Apache-2.0",
                "developer": "ether",
                "subcategory": "Word processing",
                "account": "Unknown",
                "availability": "Setup required",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Word processing \u00b7 Open-source project"
            },
            {
                "id": "markmap/markmap",
                "name": "Markmap",
                "category": "Productivity",
                "icon": "\u2318",
                "url": "https://markmap.js.org/repl",
                "source": "https://github.com/markmap/markmap",
                "license": "MIT",
                "developer": "markmap",
                "subcategory": "Mind mapping",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Mind mapping \u00b7 Open-source project"
            },
            {
                "id": "gchq/CyberChef",
                "name": "CyberChef",
                "category": "Utilities",
                "icon": "\u2699",
                "url": "https://gchq.github.io/CyberChef/",
                "source": "https://github.com/gchq/CyberChef",
                "license": "Apache-2.0",
                "developer": "gchq",
                "subcategory": "Converters",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Converters \u00b7 Open-source project"
            },
            {
                "id": "CorentinTh/it-tools",
                "name": "IT Tools",
                "category": "Development",
                "icon": "\u2692",
                "url": "https://it-tools.tech",
                "source": "https://github.com/CorentinTh/it-tools",
                "license": "GPL-3.0",
                "developer": "CorentinTh",
                "subcategory": "Debugging",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Debugging \u00b7 Open-source project"
            },
            {
                "id": "schlagmichdoch/PairDrop",
                "name": "PairDrop",
                "category": "Files & storage",
                "icon": "\u2194",
                "url": "https://pairdrop.net",
                "source": "https://github.com/schlagmichdoch/PairDrop",
                "license": "GPL-3.0",
                "developer": "schlagmichdoch",
                "subcategory": "File sharing",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "File sharing \u00b7 Open-source project"
            },
            {
                "id": "GoogleChromeLabs/squoosh",
                "name": "Squoosh",
                "category": "Photography",
                "icon": "\u25a8",
                "url": "https://squoosh.app",
                "source": "https://github.com/GoogleChromeLabs/squoosh",
                "license": "Apache-2.0",
                "developer": "GoogleChromeLabs",
                "subcategory": "Image compression",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Image compression \u00b7 Open-source project"
            },
            {
                "id": "hoppscotch/hoppscotch",
                "name": "Hoppscotch",
                "category": "Development",
                "icon": "\u2197",
                "url": "https://hoppscotch.io",
                "source": "https://github.com/hoppscotch/hoppscotch",
                "license": "MIT",
                "developer": "hoppscotch",
                "subcategory": "API testing",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "API testing \u00b7 Open-source project"
            },
            {
                "id": "AykutSarac/jsoncrack.com",
                "name": "JSON Crack",
                "category": "Development",
                "icon": "\u2318",
                "url": "https://jsoncrack.com/editor",
                "source": "https://github.com/AykutSarac/jsoncrack.com",
                "license": "Apache-2.0",
                "developer": "AykutSarac",
                "subcategory": "Debugging",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Debugging \u00b7 Open-source project"
            },
            {
                "id": "mermaid-js/mermaid-live-editor",
                "name": "Mermaid Live",
                "category": "Development",
                "icon": "\u25c7",
                "url": "https://mermaid.live",
                "source": "https://github.com/mermaid-js/mermaid-live-editor",
                "license": "MIT",
                "developer": "mermaid-js",
                "subcategory": "Diagrams",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Diagrams \u00b7 Open-source project"
            },
            {
                "id": "google/blockly-games",
                "name": "Blockly",
                "category": "Education",
                "icon": "\u25a6",
                "url": "https://blockly.games",
                "source": "https://github.com/google/blockly-games",
                "license": "Apache-2.0",
                "developer": "google",
                "subcategory": "Coding",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Coding \u00b7 Open-source project"
            },
            {
                "id": "lichess-org/lila",
                "name": "Lichess",
                "category": "Games",
                "icon": "\u265e",
                "url": "https://lichess.org",
                "source": "https://github.com/lichess-org/lila",
                "license": "AGPL-3.0",
                "developer": "lichess-org",
                "subcategory": "Board games",
                "account": "Optional account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Board games \u00b7 Open-source project"
            },
            {
                "id": "gabrielecirulli/2048",
                "name": "2048",
                "category": "Games",
                "icon": "\u25a6",
                "url": "https://gabrielecirulli.github.io/2048/",
                "source": "https://github.com/gabrielecirulli/2048",
                "license": "MIT",
                "developer": "gabrielecirulli",
                "subcategory": "Puzzles",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Puzzles \u00b7 Open-source project"
            },
            {
                "id": "actualbudget/actual",
                "name": "Actual Budget",
                "category": "Finance",
                "icon": "\uff04",
                "url": "https://actualbudget.org",
                "source": "https://github.com/actualbudget/actual",
                "license": "MIT",
                "developer": "actualbudget",
                "subcategory": "Budgeting",
                "account": "Unknown",
                "availability": "Setup required",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Budgeting \u00b7 Open-source project"
            },
            {
                "id": "openfoodfacts/openfoodfacts-server",
                "name": "Open Food Facts",
                "category": "Food & nutrition",
                "icon": "\u2667",
                "url": "https://world.openfoodfacts.org",
                "source": "https://github.com/openfoodfacts/openfoodfacts-server",
                "license": "AGPL-3.0",
                "developer": "openfoodfacts",
                "subcategory": "Ingredient scanning",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Ingredient scanning \u00b7 Open-source project"
            },
            {
                "id": "bitwarden/clients",
                "name": "Bitwarden",
                "category": "Security & privacy",
                "icon": "\u25a3",
                "url": "https://vault.bitwarden.com",
                "source": "https://github.com/bitwarden/clients",
                "license": "GPL-3.0",
                "developer": "bitwarden",
                "subcategory": "Passwords",
                "account": "Account required",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Passwords \u00b7 Open-source project"
            },
            {
                "id": "keeweb/keeweb",
                "name": "KeeWeb",
                "category": "Security & privacy",
                "icon": "\u26bf",
                "url": "https://app.keeweb.info",
                "source": "https://github.com/keeweb/keeweb",
                "license": "MIT",
                "developer": "keeweb",
                "subcategory": "Passwords",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Passwords \u00b7 Open-source project"
            },
            {
                "id": "openstreetmap/openstreetmap-website",
                "name": "OpenStreetMap",
                "category": "Maps & navigation",
                "icon": "\u2316",
                "url": "https://openstreetmap.org",
                "source": "https://github.com/openstreetmap/openstreetmap-website",
                "license": "GPL-2.0",
                "developer": "openstreetmap",
                "subcategory": "Maps",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Maps \u00b7 Open-source project"
            },
            {
                "id": "wikimedia/mediawiki",
                "name": "Wikipedia",
                "category": "Books & reading",
                "icon": "W",
                "url": "https://wikipedia.org",
                "source": "https://github.com/wikimedia/mediawiki",
                "license": "GPL-2.0-or-later",
                "developer": "wikimedia",
                "subcategory": "Encyclopedias",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Encyclopedias \u00b7 Open-source project"
            },
            {
                "id": "WordPress/openverse",
                "name": "Openverse",
                "category": "Art & design",
                "icon": "\u266b",
                "url": "https://openverse.org",
                "source": "https://github.com/WordPress/openverse",
                "license": "MIT",
                "developer": "WordPress",
                "subcategory": "Illustration",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Illustration \u00b7 Open-source project"
            },
            {
                "id": "pkalogiros/AudioMass",
                "name": "Audiomass",
                "category": "Music & audio",
                "icon": "\u266b",
                "url": "https://audiomass.co",
                "source": "https://github.com/pkalogiros/AudioMass",
                "license": "MIT",
                "developer": "pkalogiros",
                "subcategory": "Audio editing",
                "account": "No account",
                "availability": "Browser",
                "platform": "Web",
                "offline": "Unknown",
                "privacy": "Unknown",
                "description": "Audio editing \u00b7 Open-source project"
            }
        ],
        /* GitHub developer collection synchronization */
        developerStatus: 'Loading GitHub collection…',
        developerBusy: false,
        developerUpdated: 0,
        developerRepos: [],
        get developerProjects() {
            return this.developerRepos.filter(a => !a.url && (!this.storeQuery || [
                a.name,
                a.description,
                {
                    "id": "hextris/hextris",
                    "name": "Hextris",
                    "category": "Games",
                    "subcategory": "Puzzles",
                    "icon": "\u25c7",
                    "url": "https://hextris.io/",
                    "source": "https://github.com/Hextris/hextris",
                    "license": "GPL-3.0",
                    "developer": "Hextris",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Open-source game"
                },
                {
                    "id": "openttd/openttd",
                    "name": "OpenTTD",
                    "category": "Games",
                    "subcategory": "Simulation",
                    "icon": "\u25c7",
                    "url": "https://www.openttd.org/",
                    "source": "https://github.com/OpenTTD/OpenTTD",
                    "license": "GPL-2.0",
                    "developer": "OpenTTD",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Open-source game"
                },
                {
                    "id": "anuken/mindustry",
                    "name": "Mindustry",
                    "category": "Games",
                    "subcategory": "Strategy",
                    "icon": "\u25c7",
                    "url": "https://mindustrygame.github.io/",
                    "source": "https://github.com/Anuken/Mindustry",
                    "license": "GPL-3.0",
                    "developer": "Anuken",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Open-source game"
                },
                {
                    "id": "0ad/0ad",
                    "name": "0 A.D.",
                    "category": "Games",
                    "subcategory": "Strategy",
                    "icon": "\u25c7",
                    "url": "https://play0ad.com/",
                    "source": "https://github.com/0ad/0ad",
                    "license": "GPL-2.0",
                    "developer": "0ad",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Open-source game"
                }
            ].join(' ').toLowerCase().includes(this.storeQuery.toLowerCase())));
        },
        async syncDeveloper(force = false) {
            if (this.developerBusy)
                return;
            if (!force && Date.now() - this.developerUpdated < 3600000)
                return;
            this.developerBusy = true;
            this.developerStatus = 'Syncing GitHub…';
            try {
                let repos = [], next = 'https://api.github.com/users/michaelsboost/repos?per_page=100&sort=updated';
                while (next) {
                    let r = await fetch(next, { headers: { Accept: 'application/vnd.github+json' } });
                    if (!r.ok)
                        throw Error(r.status === 403 || r.status === 429 ? 'GitHub rate limit reached' : 'GitHub unavailable');
                    let batch = await r.json();
                    repos.push(...batch);
                    next = (r.headers.get('Link') || '').match(/<([^>]+)>; rel="next"/)?.[1] || '';
                    if (!next && batch.length === 100) {
                        let page = repos.length / 100 + 1;
                        next = 'https://api.github.com/users/michaelsboost/repos?per_page=100&sort=updated&page=' + page;
                    }
                    if (repos.length > 10000)
                        throw Error('Catalog too large');
                }
                let allowed = /^(MIT|Apache-2.0|BSD-[23]-Clause|GPL-[23]\.0(-only|-or-later)?|LGPL-[23]\.[01](-only|-or-later)?|AGPL-3\.0(-only|-or-later)?|MPL-2.0|ISC|Unlicense|0BSD|CC0-1.0|Zlib|BSL-1.0)$/;
                let list = repos.filter(r => !r.fork && !r.archived && !r.disabled).map(r => {
                    let license = r.license?.spdx_id || 'Unverified', url = '';
                    try {
                        let u = new URL(r.homepage || '');
                        if (u.protocol === 'https:' && u.hostname !== 'github.com')
                            url = u.href;
                    }
                    catch (e) { }
                    if (!allowed.test(license))
                        url = '';
                    return {
                        id: r.full_name.toLowerCase(),
                        name: r.name,
                        description: r.description || '',
                        category: 'Developer projects',
                        topics: r.topics || [],
                        account: url ? 'No account' : 'Unknown',
                        availability: url ? 'Browser' : 'Unknown',
                        platform: 'Web',
                        icon: '⌘',
                        url,
                        source: r.html_url,
                        license,
                        developer: 'michaelsboost'
                    };
                });
                this.applyDeveloper(list);
                this.developerUpdated = Date.now();
                try {
                    localStorage.setItem('boost-developer-cache', JSON.stringify({ list, at: this.developerUpdated }));
                }
                catch (e) { }
                this.developerStatus = 'Synced · ' + list.length + ' projects';
            }
            catch (e) {
                this.developerStatus = (e.message || 'Sync unavailable') + (this.developerRepos.length ? ' · showing cached projects' : ' · try again later');
            }
            finally {
                this.developerBusy = false;
            }
        },
        applyDeveloper(list) {
            list = list.map(a => /^(makina|maqeena)$/i.test(a.name) ? { ...a, name: 'Maqeena' } : a).map(a => ({ ...a, category: this.classify(a)[0], subcategory: this.classify(a)[1] })).map(a => a.url ? {
                ...a,
                account: "No account",
                availability: "Browser",
                platform: "Web"
            } : a);
            this.developerRepos = list;
            this.catalog = [...this.catalog.filter(a => a.developer !== 'michaelsboost'), ...list.filter(a => a.url)];
        },
        /* Store taxonomy and application filtering */
        alternativeGroup: "",
        alternatives: [
            ["Figma", [
                    "TouchDrawer",
                    "Penpot",
                    "Excalidraw",
                    "Graphite"
                ]],
            ["Google Maps", ["OpenStreetMap"]],
            ["Google Docs", ["CryptPad", "Etherpad", "CodiMD"]],
            ["Zoom", ["Jitsi Meet", "Jitsi"]],
            ["LastPass", ["Bitwarden"]],
            ["YouTube", ["PeerTube", "Videos"]],
            ["Todoist", ["Tasks", "Super Productivity"]],
            ["Microsoft Excel", ["CryptPad", "ONLYOFFICE"]],
            ["Trello", ["Wekan", "Kanboard"]],
            ["Notion", ["AppFlowy", "Logseq"]],
            ["Slack", ["Element", "Mattermost"]],
            ["Google Analytics", ["Matomo"]],
            ["Dropbox", ["Nextcloud", "Files"]],
            ["Spotify", ["Funkwhale"]],
            ["Microsoft Paint", ["miniPaint", "JS Paint", "Kleki"]],
            ["GitHub", ["Codeberg"]],
            ["Google Photos", ["Immich"]],
            ["Canva", ["Excalidraw", "TouchDrawer"]],
            ["Photoshop / Affinity Photo", [
                    "PhotoCraft",
                    "miniPaint",
                    "Kleki",
                    "JS Paint"
                ]],
            ["Illustrator / Affinity Designer", ["TouchDrawer", "Graphite", "SVG-Edit"]],
            ["Miro", ["Excalidraw", "WBO", "diagrams.net"]],
            ["Google Keep", ["Notes", "CryptPad", "CodiMD"]]
        ],
        storeQuery: '',
        category: 'All',
        subcategory: 'All',
        detail: null,
        storeFilter: 'All',
        storeTab: 'Discover',
        filterOpen: false,
        accountFilter: 'All',
        availabilityFilter: 'All',
        offlineFilter: 'All',
        privacyFilter: 'All',
        licenseFilter: 'All',
        platformFilter: 'All',
        sortStore: 'Recommended',
        taxonomy: {
            "Art & design": [
                "Graphic design",
                "Vector graphics",
                "Illustration",
                "Painting",
                "Pixel art",
                "UI/UX",
                "Prototyping",
                "Typography",
                "Color palettes",
                "Animation",
                "3D modeling",
                "CAD"
            ],
            "Photography": [
                "Camera",
                "Photo editing",
                "Galleries",
                "RAW processing",
                "Filters",
                "Image compression",
                "Image conversion",
                "Metadata"
            ],
            "Video": [
                "Video editing",
                "Playback",
                "Streaming",
                "Screen recording",
                "Subtitles",
                "Conversion",
                "Motion graphics"
            ],
            "Music & audio": [
                "Music production",
                "Audio editing",
                "Synthesizers",
                "Instruments",
                "MIDI",
                "Podcasts",
                "Radio",
                "Notation",
                "Audio players",
                "Recording"
            ],
            "Productivity": [
                "Tasks",
                "Calendars",
                "Reminders",
                "Notes",
                "Kanban",
                "Time tracking",
                "Focus",
                "Project management",
                "Mind mapping",
                "Whiteboards"
            ],
            "Office & documents": [
                "Word processing",
                "Spreadsheets",
                "Presentations",
                "PDFs",
                "Scanning",
                "OCR",
                "Forms",
                "Document conversion"
            ],
            "Development": [
                "Code editors",
                "IDEs",
                "Web development",
                "No-code",
                "Low-code",
                "Git",
                "Terminals",
                "API testing",
                "Databases",
                "Debugging",
                "Game development",
                "Diagrams"
            ],
            "Artificial intelligence": [
                "Chat assistants",
                "Local models",
                "Image generation",
                "Speech recognition",
                "Text generation",
                "Machine learning",
                "Automation"
            ],
            "Internet": [
                "Browsers",
                "Search engines",
                "Bookmarks",
                "RSS",
                "Downloads",
                "Web archives",
                "Website tools"
            ],
            "Communication": [
                "Messaging",
                "Email",
                "Voice calls",
                "Video conferencing",
                "SMS",
                "Contacts",
                "Collaboration"
            ],
            "Social & communities": [
                "Social networks",
                "Federated platforms",
                "Forums",
                "Blogging",
                "Community management"
            ],
            "Security & privacy": [
                "Passwords",
                "Authentication",
                "Encryption",
                "VPNs",
                "Firewalls",
                "Tracker blocking",
                "Security auditing",
                "Secure storage"
            ],
            "Files & storage": [
                "File managers",
                "Cloud storage",
                "Synchronization",
                "Backups",
                "File sharing",
                "Compression",
                "Archives"
            ],
            "Education": [
                "Courses",
                "Flashcards",
                "Quizzes",
                "Language learning",
                "Mathematics",
                "Coding",
                "Classroom tools",
                "Study aids"
            ],
            "Science & research": [
                "Astronomy",
                "Biology",
                "Chemistry",
                "Physics",
                "Simulations",
                "Statistics",
                "Data analysis",
                "Research management"
            ],
            "Books & reading": [
                "Ebooks",
                "Audiobooks",
                "Comics",
                "Libraries",
                "Dictionaries",
                "Encyclopedias",
                "Reading trackers"
            ],
            "Writing & publishing": [
                "Creative writing",
                "Markdown",
                "Journaling",
                "Screenwriting",
                "Blogging",
                "Grammar",
                "Publishing"
            ],
            "Games": [
                "Action",
                "Adventure",
                "Arcade",
                "Racing",
                "Puzzles",
                "Strategy",
                "Simulation",
                "RPG",
                "Platformers",
                "Sandbox",
                "Survival",
                "Board games",
                "Card games",
                "Sports",
                "Educational",
                "Multiplayer",
                "Emulation"
            ],
            "Health & wellness": [
                "Health tracking",
                "Medication reminders",
                "Mental health",
                "Meditation",
                "Sleep",
                "Personal health records"
            ],
            "Fitness & sports": [
                "Workout planning",
                "Strength training",
                "Running",
                "Cycling",
                "Yoga",
                "Exercise tracking",
                "Sports scores"
            ],
            "Food & nutrition": [
                "Meal planning",
                "Recipes",
                "Nutrition tracking",
                "Ingredient scanning",
                "Vegan living",
                "Grocery lists",
                "Pantry management"
            ],
            "Finance": [
                "Budgeting",
                "Expenses",
                "Accounting",
                "Invoices",
                "Currency conversion",
                "Financial calculators",
                "Portfolio tracking"
            ],
            "Shopping": [
                "Shopping lists",
                "Product comparison",
                "Price tracking",
                "Barcode scanning",
                "Inventory"
            ],
            "Maps & navigation": [
                "Maps",
                "GPS",
                "Routing",
                "Public transit",
                "Hiking",
                "Cycling",
                "Geocaching",
                "GIS"
            ],
            "Travel": [
                "Trip planning",
                "Itineraries",
                "Packing lists",
                "Travel journals",
                "Translation",
                "Transportation"
            ],
            "Weather": [
                "Forecasts",
                "Radar",
                "Air quality",
                "Climate data",
                "Severe weather",
                "Weather stations"
            ],
            "Environment & sustainability": [
                "Biodiversity",
                "Conservation",
                "Recycling",
                "Carbon tracking",
                "Renewable energy",
                "Gardening",
                "Animal welfare"
            ],
            "Home & lifestyle": [
                "Parenting",
                "Home automation",
                "Household management",
                "DIY",
                "Maintenance",
                "Hobbies",
                "Personal organization"
            ],
            "Business": [
                "CRM",
                "ERP",
                "Team management",
                "Customer support",
                "Scheduling",
                "Point of sale",
                "E-commerce",
                "Analytics"
            ],
            "Networking & infrastructure": [
                "Servers",
                "Containers",
                "Remote access",
                "Network monitoring",
                "DNS",
                "Hosting",
                "DevOps"
            ],
            "System & customization": [
                "Launchers",
                "Dashboards",
                "Wallpapers",
                "Icon packs",
                "Themes",
                "Widgets",
                "System monitoring",
                "App managers"
            ],
            "Utilities": [
                "Calculators",
                "Clocks",
                "Timers",
                "Converters",
                "QR codes",
                "Random generators",
                "Clipboard tools",
                "Text utilities"
            ],
            "Accessibility": [
                "Screen readers",
                "Magnification",
                "Text-to-speech",
                "Speech-to-text",
                "Assistive communication",
                "Alternative input"
            ],
            "News & information": [
                "News readers",
                "Public data",
                "Reference tools",
                "Fact-checking",
                "Government information"
            ],
            "Emergency & preparedness": [
                "First aid references",
                "Emergency planning",
                "Survival tools",
                "Disaster information",
                "Offline resources"
            ],
            "Languages & translation": [
                "Translation",
                "Dictionaries",
                "Pronunciation",
                "Vocabulary",
                "Transcription",
                "Localization"
            ]
        },
        classify(a) {
            let n = a.name.toLowerCase().replace(/[^a-z0-9]/g, '');
            let known = {
                lovedad: ['Home & lifestyle', 'Parenting'],
                motivate: ['Health & wellness', 'Mental health'],
                femscape: ['Education', 'Courses'],
                kodeweave: ['Development', 'Code editors'],
                touchdrawer: ['Art & design', 'Vector graphics'],
                polyrise: ['Development', 'No-code'],
                budjut: ['Finance', 'Budgeting'],
                zerra: ['Environment & sustainability', 'Recycling'],
                beacon: ['Emergency & preparedness', 'Survival tools'],
                urbanforager: ['Education', 'Study aids']
            };
            if (known[n])
                return known[n];
            let s = [a.name, a.description, ...(a.topics || [])].join(' ').toLowerCase();
            for (let [r, c, sub] of [
                [/vegan|nutrition|meal plan|recipe/, 'Food & nutrition', 'Vegan living'],
                [/budget|trading|finance/, 'Finance', 'Budgeting'],
                [/parenting|child mode|family support/, 'Home & lifestyle', 'Parenting'],
                [/affirmation|mental health|motivation|meditation/, 'Health & wellness', 'Mental health'],
                [/feminism|educational|learning|quiz/, 'Education', 'Study aids'],
                [/code editor|coding playground|development environment|web development|programming/, 'Development', 'Web development'],
                [/vector drawing|vector graphics|image editor|graphic design|animation studio/, 'Art & design', 'Graphic design'],
                [/game|chess|puzzle/, 'Games', 'Puzzles'],
                [/launcher|wallpaper/, 'System & customization', 'Launchers'],
                [/film|video|makina/, 'Video', 'Streaming'],
                [/fitness|workout/, 'Fitness & sports', 'Workout planning'],
                [/note taking|task manager|calendar/, 'Productivity', 'Notes']
            ])
                if (r.test(s))
                    return [c, sub];
            return ['Developer projects', 'Unclassified'];
        },
        /* Custom folders and app organization */
        customFolders: [],
        folderAssignments: {},
        get folderNames() {
            return [...new Set([...this.customFolders, ...this.apps.map(a => this.appCategory(a))])].sort();
        },
        createFolder() {
            let n = prompt("Folder name")?.trim();
            if (n && n !== "All" && !this.folderNames.includes(n)) {
                this.customFolders.push(n);
                this.active = n;
                this.save();
            }
        },
        deleteFolder(n) {
            if (!confirm("Remove folder? Apps will return to their default folders."))
                return;
            this.customFolders = this.customFolders.filter(f => f !== n);
            for (let k in this.folderAssignments)
                if (this.folderAssignments[k] === n)
                    delete this.folderAssignments[k];
            this.active = "All";
            this.save();
        },
        appCategory(a) {
            return this.folderAssignments[a.id] || this.catalog.find(b => b.id === a.id)?.category || a.category || 'Other';
        },
        get categories() {
            return [...new Set([...Object.keys(this.taxonomy), ...this.catalog.map(a => a.category)])];
        },
        get storeApps() {
            let list = this.catalog.filter(a => a.availability === 'Browser').filter(a => (!this.alternativeGroup || this.alternatives.find(g => g[0] === this.alternativeGroup)?.[1].includes(a.name)) && (this.category === 'All' || (this.category === 'michaelsboost' ? a.developer === 'michaelsboost' : a.category === this.category)) && (this.subcategory === 'All' || a.subcategory === this.subcategory) && (!this.storeQuery || [
                a.name,
                a.category,
                a.subcategory,
                a.developer,
                a.description
            ].join(' ').toLowerCase().includes(this.storeQuery.toLowerCase())) && (this.storeTab !== 'My apps' || this.installed(a)) && [
                ['accountFilter', 'account'],
                ['availabilityFilter', 'availability'],
                ['offlineFilter', 'offline'],
                ['privacyFilter', 'privacy'],
                ['licenseFilter', 'license'],
                ['platformFilter', 'platform']
            ].every(([f, k]) => this[f] === 'All' || (a[k] || 'Unknown') === this[f]));
            return this.sortStore === 'Alphabetical' ? list.sort((a, b) => a.name.localeCompare(b.name)) : list;
        },
        resetFilters() {
            this.accountFilter = this.availabilityFilter = this.offlineFilter = this.privacyFilter = this.licenseFilter = this.platformFilter = 'All';
        },
        selectCategory(c) {
            this.category = c;
            this.subcategory = 'All';
            this.storeTab = 'Search';
        },
        installed(a) {
            return this.apps.some(x => x.id === a.id);
        },
        install(a) {
            if (this.installed(a))
                return;
            let name = a.name;
            if (this.apps.some(x => x.name === name))
                name += ' (Store)';
            this.apps.push({ ...a, name });
            this.fav.push(name);
            this.save();
        },
        /* Alphabet navigation and derived launcher lists */
        get letters() {
            return ['★', ...new Set(this.apps.map(a => a.name[0].toUpperCase()).sort())];
        },
        get favorites() {
            return this.fav.map(n => this.apps.find(a => a.name === n)).filter(Boolean);
        },
        get visible() {
            return [...this.apps].sort((a, b) => a.name.localeCompare(b.name)).filter(a => this.query ? a.name.toLowerCase().includes(this.query.toLowerCase()) : (this.active === 'All' || (this.prefs.appView === 'Folders' ? this.appCategory(a) === this.active : this.prefs.appView === 'Grid' || a.name.toUpperCase().startsWith(this.active))));
        },
        /* Playback progress and layout presets */
        audioTime: 0,
        audioDuration: 0,
        audioStamp(t) {
            t = Math.floor(t || 0);
            return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
        },
        layoutPresets: [
            { id: 'classic', name: 'Zen Classic', desc: 'Original minimalist list' },
            { id: 'grid', name: 'Zen Grid', desc: 'Balanced icon grid' },
            { id: 'focus', name: 'Zen Focus', desc: 'Four favorites, more space' },
            { id: 'centered', name: 'Zen Centered', desc: 'Centered clock and applications' }
        ],
        applyLayout(id, persist = true) {
            if (id === 'flow') id = 'centered'; // Migrate the retired portrait preset.
            if (!this.layoutPresets.some(x => x.id === id))
                id = 'classic';
            let d = this.prefs.desktopLayout === 'left' ? 'left' : 'right';
            Object.assign(this.prefs, {
                layout: id,
                desktopLayout: d,
                desktopSplit: ['left', 'right'].includes(d),
                appsSide: d === 'left' ? 'left' : 'right',
                splitRatio: 50,
                side: 'right',
                density: id === 'focus' ? 56 : 48,
                clockSize: id === 'focus' ? 76 : 60,
                weatherSize: 20,
                showClock: true,
                greeting: true,
                date: true,
                showMessage: id === 'classic' || id === 'centered',
                showMusic: id === 'classic' || id === 'centered',
                showCollections: id === 'classic' || id === 'centered',
                showStatus: true
            });
            if (persist)
                this.save();
        },
        /* Initialization, persistence and user actions */
        init() {
            this.$nextTick(() => {
                let m = this.prefs.material;
                this.prefs.material = ({
                    transparent: 'floating-glass',
                    frosted: 'floating-frosted',
                    full: 'full-frosted',
                    matte: 'floating-solid',
                    custom: 'floating-frosted'
                })[m] || m || 'full-glass';
                this.prefs.edgeToEdge = this.prefs.material.startsWith('full-');
                this.prefs.mode = 'adaptive';
                this.prefs.overlay = false;
                this.applyLayout(this.prefs.layout, false);
            });
            this.$nextTick(() => {
                let old = this.apps.find(a => a.id === 'boost:soundscape'), music = this.apps.find(a => a.id === 'boost:music');
                if (old && !music) {
                    old.id = 'boost:music';
                    music = old;
                }
                if (music) {
                    music.name = 'Listen';
                    music.url = 'boost:music';
                }
                this.apps = this.apps.filter(a => !['boost:soundscape', 'v4:Podcasts'].includes(a.id));
                this.catalog = this.catalog.filter(a => !['boost:soundscape', 'v4:Podcasts'].includes(a.id));
                this.fav = [...new Set(this.fav.map(n => [
                        'Music & Relaxation',
                        'Music',
                        'Podcasts',
                        'Soundscape'
                    ].includes(n) ? 'Listen' : n))];
                this.save();
            });
            let mq = matchMedia('(prefers-color-scheme: light)');
            mq.addEventListener?.('change', e => this.systemLight = e.matches);
            let baseline = null;
            window.addEventListener('deviceorientation', e => {
                if (!this.prefs.motion) {
                    baseline = null;
                    return;
                }
                if (e.gamma == null || e.beta == null || matchMedia('(prefers-reduced-motion: reduce)').matches)
                    return;
                if (!baseline)
                    baseline = [e.gamma, e.beta];
                this.motionX = Math.max(-22, Math.min(22, (e.gamma - baseline[0]) * .85));
                this.motionY = Math.max(-22, Math.min(22, (e.beta - baseline[1]) * .85));
                this.motionStatus = 'Tilt active';
            });
            window.addEventListener('pointermove', e => {
                if (this.prefs.motion && e.pointerType === 'mouse' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    this.motionX = (e.clientX / innerWidth - .5) * 36;
                    this.motionY = (e.clientY / innerHeight - .5) * 36;
                    this.motionStatus = 'Pointer motion active';
                }
            });
            this.catalog.push(...[
                {
                    "id": "v26:GIMP",
                    "name": "GIMP",
                    "url": "https://www.gimp.org/",
                    "source": "https://gitlab.gnome.org/GNOME/gimp",
                    "license": "GPL-3.0",
                    "category": "Photography",
                    "subcategory": "Photo editing",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Photo editing \u00b7 Open-source project"
                },
                {
                    "id": "v26:Krita",
                    "name": "Krita",
                    "url": "https://krita.org/",
                    "source": "https://invent.kde.org/graphics/krita",
                    "license": "GPL-3.0",
                    "category": "Art & design",
                    "subcategory": "Drawing",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Drawing \u00b7 Open-source project"
                },
                {
                    "id": "v26:PhotoDemon",
                    "name": "PhotoDemon",
                    "url": "https://photodemon.org/",
                    "source": "https://github.com/tannerhelland/PhotoDemon",
                    "license": "BSD-3-Clause",
                    "category": "Photography",
                    "subcategory": "Photo editing",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Photo editing \u00b7 Open-source project"
                },
                {
                    "id": "v26:Inkscape",
                    "name": "Inkscape",
                    "url": "https://inkscape.org/",
                    "source": "https://gitlab.com/inkscape/inkscape",
                    "license": "GPL-2.0",
                    "category": "Art & design",
                    "subcategory": "Vector graphics",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Vector graphics \u00b7 Open-source project"
                },
                {
                    "id": "v26:ONLYOFFICE",
                    "name": "ONLYOFFICE",
                    "url": "https://www.onlyoffice.com/",
                    "source": "https://github.com/ONLYOFFICE/DocumentServer",
                    "license": "AGPL-3.0",
                    "category": "Productivity",
                    "subcategory": "Office",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Office \u00b7 Open-source project"
                },
                {
                    "id": "v26:Wekan",
                    "name": "Wekan",
                    "url": "https://wekan.github.io/",
                    "source": "https://github.com/wekan/wekan",
                    "license": "MIT",
                    "category": "Productivity",
                    "subcategory": "Tasks",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Tasks \u00b7 Open-source project"
                },
                {
                    "id": "v26:Kanboard",
                    "name": "Kanboard",
                    "url": "https://kanboard.org/",
                    "source": "https://github.com/kanboard/kanboard",
                    "license": "MIT",
                    "category": "Productivity",
                    "subcategory": "Tasks",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Tasks \u00b7 Open-source project"
                },
                {
                    "id": "v26:AppFlowy",
                    "name": "AppFlowy",
                    "url": "https://appflowy.com/",
                    "source": "https://github.com/AppFlowy-IO/AppFlowy",
                    "license": "AGPL-3.0",
                    "category": "Productivity",
                    "subcategory": "Notes",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Notes \u00b7 Open-source project"
                },
                {
                    "id": "v26:Logseq",
                    "name": "Logseq",
                    "url": "https://logseq.com/",
                    "source": "https://github.com/logseq/logseq",
                    "license": "AGPL-3.0",
                    "category": "Productivity",
                    "subcategory": "Notes",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Notes \u00b7 Open-source project"
                },
                {
                    "id": "v26:Element",
                    "name": "Element",
                    "url": "https://app.element.io/",
                    "source": "https://github.com/element-hq/element-web",
                    "license": "AGPL-3.0",
                    "category": "Communication",
                    "subcategory": "Messaging",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Messaging \u00b7 Open-source project"
                },
                {
                    "id": "v26:Mattermost",
                    "name": "Mattermost",
                    "url": "https://mattermost.com/",
                    "source": "https://github.com/mattermost/mattermost",
                    "license": "AGPL-3.0",
                    "category": "Communication",
                    "subcategory": "Messaging",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Messaging \u00b7 Open-source project"
                },
                {
                    "id": "v26:Matomo",
                    "name": "Matomo",
                    "url": "https://matomo.org/",
                    "source": "https://github.com/matomo-org/matomo",
                    "license": "GPL-3.0",
                    "category": "Development",
                    "subcategory": "Analytics",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Analytics \u00b7 Open-source project"
                },
                {
                    "id": "v26:Funkwhale",
                    "name": "Funkwhale",
                    "url": "https://funkwhale.audio/",
                    "source": "https://dev.funkwhale.audio/funkwhale/funkwhale",
                    "license": "AGPL-3.0",
                    "category": "Music & audio",
                    "subcategory": "Streaming",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Streaming \u00b7 Open-source project"
                },
                {
                    "id": "v26:Firefox",
                    "name": "Firefox",
                    "url": "https://www.mozilla.org/firefox/",
                    "source": "https://github.com/mozilla-firefox/firefox",
                    "license": "MPL-2.0",
                    "category": "Utilities",
                    "subcategory": "Browsers",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Browsers \u00b7 Open-source project"
                },
                {
                    "id": "v26:Codeberg",
                    "name": "Codeberg",
                    "url": "https://codeberg.org/",
                    "source": "https://codeberg.org/forgejo/forgejo",
                    "license": "GPL-3.0",
                    "category": "Development",
                    "subcategory": "Git hosting",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Git hosting \u00b7 Open-source project"
                },
                {
                    "id": "v26:Immich",
                    "name": "Immich",
                    "url": "https://immich.app/",
                    "source": "https://github.com/immich-app/immich",
                    "license": "AGPL-3.0",
                    "category": "Photography",
                    "subcategory": "Gallery",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Setup required",
                    "platform": "Unknown",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Gallery \u00b7 Open-source project"
                },
                {
                    "id": "v26:Games",
                    "name": "Games",
                    "url": "https://www.chiark.greenend.org.uk/~sgtatham/puzzles/js/",
                    "source": "https://git.tartarus.org/simon/puzzles.git",
                    "license": "MIT",
                    "category": "Games",
                    "subcategory": "Puzzle collections",
                    "icon": "\u25a6",
                    "developer": "Community",
                    "account": "No account",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Puzzle collections \u00b7 Open-source project"
                },
                {
                    "id": "v26:Lichess",
                    "name": "Lichess",
                    "url": "https://lichess.org/",
                    "source": "https://github.com/lichess-org/lila",
                    "license": "AGPL-3.0",
                    "category": "Games",
                    "subcategory": "Board games",
                    "icon": "\u25a6",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Board games \u00b7 Open-source project"
                }
            ]);
            this.catalog.push({
                id: 'photocraft/web',
                name: 'PhotoCraft',
                category: 'Photography',
                subcategory: 'Photo editing',
                icon: '▧',
                url: 'https://photocraft.im/online',
                source: 'https://photocraft.im/online',
                license: 'Apache-2.0 / MIT',
                developer: 'Community',
                account: 'No account',
                availability: 'Browser',
                platform: 'Web',
                offline: 'Unknown',
                privacy: 'Unknown',
                description: 'Layered image editor with masks and PSD support'
            });
            this.catalog.push(...[
                {
                    "id": "v27:Penpot",
                    "name": "Penpot",
                    "url": "https://design.penpot.app/",
                    "source": "https://github.com/penpot/penpot",
                    "category": "Art & design",
                    "subcategory": "UI/UX",
                    "icon": "\u2712",
                    "license": "MPL-2.0",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "UI/UX \u00b7 Open-source web application"
                },
                {
                    "id": "v27:Graphite",
                    "name": "Graphite",
                    "url": "https://editor.graphite.rs/",
                    "source": "https://github.com/GraphiteEditor/Graphite",
                    "category": "Art & design",
                    "subcategory": "Vector graphics",
                    "icon": "\u25c6",
                    "license": "Apache-2.0",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Vector graphics \u00b7 Open-source web application"
                },
                {
                    "id": "v27:Piskel",
                    "name": "Piskel",
                    "url": "https://www.piskelapp.com/",
                    "source": "https://github.com/piskelapp/piskel",
                    "category": "Art & design",
                    "subcategory": "Pixel art",
                    "icon": "\u25a6",
                    "license": "Apache-2.0",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Pixel art \u00b7 Open-source web application"
                },
                {
                    "id": "v27:Kleki",
                    "name": "Kleki",
                    "url": "https://kleki.com/",
                    "source": "https://github.com/bitbof/kleki",
                    "category": "Art & design",
                    "subcategory": "Painting",
                    "icon": "\u270e",
                    "license": "MIT",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Painting \u00b7 Open-source web application"
                },
                {
                    "id": "v27:iNaturalist",
                    "name": "iNaturalist",
                    "url": "https://www.inaturalist.org/",
                    "source": "https://github.com/inaturalist/inaturalist",
                    "category": "Environment & sustainability",
                    "subcategory": "Biodiversity",
                    "icon": "\u2740",
                    "license": "MIT",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Biodiversity \u00b7 Open-source web application"
                },
                {
                    "id": "v27:Open Food Facts",
                    "name": "Open Food Facts",
                    "url": "https://world.openfoodfacts.org/",
                    "source": "https://github.com/openfoodfacts/openfoodfacts-server",
                    "category": "Environment & sustainability",
                    "subcategory": "Food",
                    "icon": "\u2667",
                    "license": "AGPL-3.0",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Food \u00b7 Open-source web application"
                },
                {
                    "id": "v27:OpenStreetMap",
                    "name": "OpenStreetMap",
                    "url": "https://www.openstreetmap.org/",
                    "source": "https://github.com/openstreetmap/openstreetmap-website",
                    "category": "Maps & navigation",
                    "subcategory": "Maps",
                    "icon": "\u2316",
                    "license": "GPL-2.0",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Maps \u00b7 Open-source web application"
                }
            ]);
            this.catalog.push(...[
                {
                    "id": "v28:JS Paint",
                    "name": "JS Paint",
                    "url": "https://jspaint.app/",
                    "source": "https://github.com/1j01/jspaint",
                    "category": "Photography",
                    "subcategory": "Photo editing",
                    "license": "MIT",
                    "icon": "\u25a7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Photo editing \u00b7 Web application"
                },
                {
                    "id": "v28:SVG-Edit",
                    "name": "SVG-Edit",
                    "url": "https://svgedit.netlify.app/editor/index.html",
                    "source": "https://github.com/SVG-Edit/svgedit",
                    "category": "Art & design",
                    "subcategory": "Vector graphics",
                    "license": "MIT",
                    "icon": "\u2712",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Vector graphics \u00b7 Web application"
                },
                {
                    "id": "v28:Hextris",
                    "name": "Hextris",
                    "url": "https://hextris.io/",
                    "source": "https://github.com/Hextris/hextris",
                    "category": "Games",
                    "subcategory": "Arcade",
                    "license": "GPL-3.0",
                    "icon": "\u2b21",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Arcade \u00b7 Web application"
                },
                {
                    "id": "v28:OpenStreetMap",
                    "name": "OpenStreetMap",
                    "url": "https://www.openstreetmap.org/",
                    "source": "https://github.com/openstreetmap/openstreetmap-website",
                    "category": "Maps & navigation",
                    "subcategory": "Maps",
                    "license": "GPL-2.0",
                    "icon": "\u2316",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Maps \u00b7 Web application"
                },
                {
                    "id": "v28:Etherpad",
                    "name": "Etherpad",
                    "url": "https://pad.riseup.net/",
                    "source": "https://github.com/ether/etherpad-lite",
                    "category": "Office & documents",
                    "subcategory": "Word processing",
                    "license": "Apache-2.0",
                    "icon": "\u25a4",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Word processing \u00b7 Web application"
                },
                {
                    "id": "v28:CodiMD",
                    "name": "CodiMD",
                    "url": "https://demo.hedgedoc.org/",
                    "source": "https://github.com/hedgedoc/hedgedoc",
                    "category": "Writing & publishing",
                    "subcategory": "Markdown",
                    "license": "AGPL-3.0",
                    "icon": "\u270e",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Markdown \u00b7 Web application"
                },
                {
                    "id": "v28:OpenBoard alternative: WBO",
                    "name": "WBO",
                    "url": "https://wbo.ophir.dev/",
                    "source": "https://github.com/lovasoa/whitebophir",
                    "category": "Productivity",
                    "subcategory": "Whiteboards",
                    "license": "AGPL-3.0",
                    "icon": "\u25c7",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Whiteboards \u00b7 Web application"
                },
                {
                    "id": "v28:Openverse",
                    "name": "Openverse",
                    "url": "https://openverse.org/",
                    "source": "https://github.com/WordPress/openverse",
                    "category": "Internet",
                    "subcategory": "Search engines",
                    "license": "MIT",
                    "icon": "\u25c9",
                    "developer": "Community",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "offline": "Unknown",
                    "privacy": "Unknown",
                    "description": "Search engines \u00b7 Web application"
                }
            ]);
            this.catalog = this.catalog.filter((a, i, arr) => arr.findIndex(b => b.name.toLowerCase() === a.name.toLowerCase()) === i);
            this.catalog.push(...[{
                    "id": "boost:soundscape",
                    "name": "Music & Relaxation",
                    "category": "Health & wellness",
                    "subcategory": "Mindfulness",
                    "icon": "\u266b",
                    "url": "boost:soundscape",
                    "source": "",
                    "license": "Bundled",
                    "developer": "Boost OS",
                    "account": "No account",
                    "availability": "Browser",
                    "platform": "Web",
                    "description": "Meditation nature ambient rain ocean wind focus relaxation"
                }, {
                    "id": "reconnect:ecosia",
                    "name": "Ecosia",
                    "category": "Environment & sustainability",
                    "subcategory": "Search",
                    "icon": "\u2667",
                    "url": "https://www.ecosia.org/",
                    "source": "",
                    "license": "Proprietary \u00b7 intentional exception",
                    "developer": "Ecosia",
                    "account": "No account",
                    "availability": "Browser",
                    "platform": "Web",
                    "description": "Environmental search engine supports climate action"
                }]);
            this.catalog.push(...[
                {
                    "id": "reconnect:happycow",
                    "name": "HappyCow",
                    "url": "https://www.happycow.net/",
                    "category": "Compassionate living",
                    "subcategory": "Vegan restaurants",
                    "icon": "\u2661",
                    "license": "Proprietary",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Vegan restaurants"
                },
                {
                    "id": "reconnect:meditation",
                    "name": "Meditation",
                    "url": "https://www.youtube.com/results?search_query=guided+meditation",
                    "category": "Mindfulness",
                    "subcategory": "Meditation breathwork",
                    "icon": "\u25c9",
                    "license": "Proprietary",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Meditation breathwork"
                },
                {
                    "id": "reconnect:grow",
                    "name": "Grow food",
                    "url": "https://www.growveg.com/",
                    "category": "Sustainable living",
                    "subcategory": "Gardening garden planning",
                    "icon": "\u2667",
                    "license": "Proprietary",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Gardening garden planning"
                },
                {
                    "id": "reconnect:plants",
                    "name": "Plant identification",
                    "url": "https://identify.plantnet.org/",
                    "category": "Nature",
                    "subcategory": "Plant identification biodiversity",
                    "icon": "\u2667",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Plant identification biodiversity"
                },
                {
                    "id": "reconnect:perma",
                    "name": "Permaculture",
                    "url": "https://www.permaculturenews.org/",
                    "category": "Sustainable living",
                    "subcategory": "Permaculture agroforestry",
                    "icon": "\u2667",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Permaculture agroforestry"
                },
                {
                    "id": "reconnect:veganic",
                    "name": "Veganic agriculture",
                    "url": "https://goveganic.net/",
                    "category": "Sustainable living",
                    "subcategory": "Veganic gardening farming",
                    "icon": "\u2667",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Veganic gardening farming"
                },
                {
                    "id": "reconnect:wiki",
                    "name": "Appropriate technology",
                    "url": "https://www.appropedia.org/",
                    "category": "Self-reliance",
                    "subcategory": "Hydroponics aquaponics mushroom farming sustainability practical skills",
                    "icon": "\u25c7",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Hydroponics aquaponics mushroom farming sustainability practical skills"
                },
                {
                    "id": "reconnect:skills",
                    "name": "Practical Action",
                    "url": "https://practicalaction.org/",
                    "category": "Self-reliance",
                    "subcategory": "Appropriate technology practical skills",
                    "icon": "\u25c7",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Appropriate technology practical skills"
                },
                {
                    "id": "reconnect:archive",
                    "name": "Internet Archive",
                    "url": "https://archive.org/",
                    "category": "Wisdom & learning",
                    "subcategory": "Books ancient wisdom education audio",
                    "icon": "\u25a4",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Books ancient wisdom education audio"
                },
                {
                    "id": "reconnect:philosophy",
                    "name": "Philosophy",
                    "url": "https://plato.stanford.edu/",
                    "category": "Wisdom & learning",
                    "subcategory": "Philosophy critical thinking",
                    "icon": "\u25a4",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Philosophy critical thinking"
                },
                {
                    "id": "reconnect:vegan",
                    "name": "Vegan nutrition",
                    "url": "https://veganhealth.org/",
                    "category": "Compassionate living",
                    "subcategory": "Plant based nutrition",
                    "icon": "\u2661",
                    "license": "Not verified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Plant based nutrition"
                },
                {
                    "id": "reconnect:youtube",
                    "name": "YouTube",
                    "url": "https://www.youtube.com/",
                    "category": "Music & audio",
                    "subcategory": "Music video meditation",
                    "icon": "\u266b",
                    "license": "Proprietary",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Music video meditation"
                },
                {
                    "id": "reconnect:vimeo",
                    "name": "Vimeo",
                    "url": "https://vimeo.com/",
                    "category": "Music & audio",
                    "subcategory": "Video music",
                    "icon": "\u266b",
                    "license": "Proprietary",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Video music"
                }
            ]);
            this.catalog.push(...[
                {
                    "id": "v4:Podcasts",
                    "name": "Podcasts",
                    "url": "https://podcastindex.org/",
                    "category": "Music & audio",
                    "subcategory": "Podcasts",
                    "icon": "\u266b",
                    "license": "Unverified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Podcasts"
                },
                {
                    "id": "v4:Project Gutenberg",
                    "name": "Project Gutenberg",
                    "url": "https://www.gutenberg.org/",
                    "category": "Education",
                    "subcategory": "Books",
                    "icon": "\u25a4",
                    "license": "Unverified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Books"
                },
                {
                    "id": "v4:Standard Ebooks",
                    "name": "Standard Ebooks",
                    "url": "https://standardebooks.org/",
                    "category": "Education",
                    "subcategory": "Books",
                    "icon": "\u25a4",
                    "license": "Unverified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Books"
                },
                {
                    "id": "v4:LibriVox",
                    "name": "LibriVox",
                    "url": "https://librivox.org/",
                    "category": "Education",
                    "subcategory": "Audiobooks",
                    "icon": "\u25a4",
                    "license": "Unverified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Audiobooks"
                },
                {
                    "id": "v4:Open Library",
                    "name": "Open Library",
                    "url": "https://openlibrary.org/",
                    "category": "Education",
                    "subcategory": "Books",
                    "icon": "\u25a4",
                    "license": "Unverified",
                    "source": "",
                    "account": "Unknown",
                    "availability": "Browser",
                    "platform": "Web",
                    "developer": "Community",
                    "description": "Books"
                }
            ]);
            this.selectedDay = this.dayKey(new Date());
            try {
                this.events = JSON.parse(localStorage.getItem("boost-events") || "[]");
            }
            catch (e) { }
            ;
            this.$nextTick(() => {
                this.apps = this.apps.filter(a => a.id !== "boost:contacts");
                this.apps.forEach(a => {
                    if (a.id === "boost:files") {
                        a.url = "https://nextcloud.com/";
                        a.account = "Account required";
                        a.availability = "Self-hosted";
                    }
                });
                this.fav = this.fav.filter(n => n !== "Contacts");
                this.save();
            });
            try {
                let n = localStorage.getItem("boost-rich-notes");
                this.notes = n ? JSON.parse(n) : [];
                let old = localStorage.getItem("boost-note");
                if (!n && old) {
                    let d = document.createElement("div");
                    d.textContent = old;
                    this.notes = [{
                            id: Date.now(),
                            title: "Previous note",
                            body: d.innerHTML,
                            updated: Date.now()
                        }];
                    this.saveNotes();
                }
                let cl = JSON.parse(localStorage.getItem("boost-clock") || "{}");
                if (cl.world)
                    this.world = cl.world;
                if (cl.alarms)
                    this.alarms = cl.alarms;
            }
            catch (e) { }
            setInterval(() => this.clockTick(), 100);
            try {
                let cache = JSON.parse(localStorage.getItem('boost-developer-cache') || 'null');
                if (cache && Array.isArray(cache.list)) {
                    this.applyDeveloper(cache.list);
                    this.developerUpdated = cache.at;
                    this.developerStatus = 'Cached GitHub collection';
                }
            }
            catch (e) { }
            try {
                let s = JSON.parse(localStorage.getItem('boost-os-foss') || '{}');
                if (s.wall)
                    this.wall = s.wall;
                this.customFolders = s.customFolders || [];
                this.folderAssignments = s.folderAssignments || {};
                if (s.prefs)
                    Object.assign(this.prefs, s.prefs);
                if (this.prefs.appView === 'Categories')
                    this.prefs.appView = 'Folders';
                if (!this.prefs.place)
                    this.prefs.place = { name: "Chicago, IL", latitude: 41.8781, longitude: -87.6298 };
                if (Array.isArray(s.fav))
                    this.fav = s.fav;
                if (Array.isArray(s.apps)) {
                    this.apps = s.apps.map(a => {
                        let base = this.catalog.find(x => x.id === a.id || x.url === a.url);
                        return base ? {
                            ...base,
                            name: a.name,
                            icon: a.icon,
                            image: a.image
                        } : (a.developer === 'Personal' && this.validUrl(a.url) || a.developer === 'michaelsboost' && a.url && a.source?.startsWith('https://github.com/michaelsboost/')) ? a : null;
                    }).filter(Boolean);
                    this.fav = this.fav.filter(n => this.apps.some(a => a.name === n));
                }
            }
            catch (e) { }
            ;
            if (!localStorage.getItem('boost-core-v21')) {
                for (let a of this.catalog.filter(a => [
                    "boost:calculator",
                    "boost:clock",
                    "boost:calendar",
                    "boost:notes",
                    "boost:tasks",
                    "boost:files",
                    "boost:camera",
                    "boost:gallery",
                    "boost:music",
                    "boost:videos",
                    "boost:weather",
                    "boost:settings",
                    "boost:app-store",
                    "boost:web-search",
                    "openstreetmap/openstreetmap-website"
                ].includes(a.id))) {
                    if (!this.installed(a))
                        this.apps.push({ ...a });
                }
                for (let n of [
                    'App Store',
                    'Files',
                    'Camera',
                    'Notes',
                    'Calendar',
                    'Calculator',
                    'Web search',
                    'Settings'
                ])
                    if (!this.fav.includes(n) && this.apps.some(a => a.name === n))
                        this.fav.push(n);
                this.save();
                try {
                    localStorage.setItem('boost-core-v21', '1');
                }
                catch (e) { }
            }
            if (!localStorage.getItem('boost-games-v28')) {
                if (!this.apps.some(a => a.id === 'v26:Games'))
                    this.apps.push({ ...this.catalog.find(a => a.id === 'v26:Games') });
                if (!this.fav.includes('Games'))
                    this.fav.push('Games');
                localStorage.setItem('boost-games-v28', '1');
            }
            if (!this.apps.some(a => a.id === 'boost:soundscape'))
                this.apps.push({ ...this.catalog.find(a => a.id === 'boost:soundscape') });
            if (!localStorage.getItem('boost-reconnect-v3')) {
                let old = JSON.parse(localStorage.getItem('boost-os-foss') || '{}');
                if (!old.prefs || old.wall === 'graphite' && !old.prefs.custom) {
                    this.wall = 'solid';
                    this.prefs.accent = '#dce4c9';
                }
                if (!this.fav.includes('Music & Relaxation'))
                    this.fav.unshift('Music & Relaxation');
                localStorage.setItem('boost-reconnect-v3', '1');
            }
            if (this.wall === 'forest' && !this.prefs.custom && !localStorage.getItem('boost-reconnect-v31'))
                this.wall = 'solid';
            localStorage.setItem('boost-reconnect-v31', '1');
            try {
                let m = localStorage.getItem('boost-media-v32');
                if (m)
                    this.savedMedia = JSON.parse(m);
                if (!localStorage.getItem('boost-media-v341')) {
                    this.savedMedia = this.savedMedia.filter(x => !x.url.includes('k783W5arEI4') && !x.url.includes('yhdI9Hf6xRQ'));
                    if (!this.savedMedia.some(x => x.url.includes('7OvMXwjEpIk')))
                        this.savedMedia.unshift({ name: 'My relaxation music', url: 'https://youtu.be/7OvMXwjEpIk?is=_G6G_oF0As0S2aXp' });
                    this.saveMediaList();
                    localStorage.setItem('boost-media-v341', '1');
                }
            }
            catch (e) { }
            ;
            if (!localStorage.getItem('boost-reconnect-v32')) {
                for (let a of this.catalog.filter(a => [
                    'reconnect:happycow',
                    'reconnect:meditation',
                    'reconnect:veganic',
                    'reconnect:plants',
                    'reconnect:wiki',
                    'reconnect:archive',
                    'reconnect:perma',
                    'reconnect:philosophy',
                    'reconnect:vegan'
                ].includes(a.id))) {
                    if (!this.installed(a))
                        this.apps.push({ ...a });
                }
                this.fav = this.fav.map(n => n === 'Soundscape' ? 'Music & Relaxation' : n);
                this.apps.forEach(a => {
                    if (a.id === 'boost:soundscape')
                        a.name = 'Music & Relaxation';
                });
                localStorage.setItem('boost-reconnect-v32', '1');
            }
            if (!localStorage.getItem('boost-v4-library')) {
                for (let a of this.catalog.filter(a => a.id.startsWith('v4:')))
                    if (!this.installed(a))
                        this.apps.push({ ...a });
                localStorage.setItem('boost-v4-library', '1');
            }
            this.$watch('screen', v => {
                if (v !== 'settings')
                    this.settingsPage = '';
            });
            this.save();
            this.syncDeveloper();
            setInterval(() => this.syncDeveloper(), 3600000);
            this.tick();
            setInterval(() => this.tick(), 1000);
            if (this.prefs.place && this.prefs.weather)
                this.refreshWeather();
            setInterval(() => {
                if (this.prefs.weather && this.prefs.place)
                    this.refreshWeather();
            }, 900000);
        },
        tick() {
            if (this.ambientUntil && Date.now() >= this.ambientUntil)
                this.stopAmbient();
            let d = new Date();
            this.time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: !this.prefs.hour24 });
            this.day = d.toLocaleDateString([], { weekday: 'long' });
            this.date = d.toLocaleDateString([], { month: 'long', day: 'numeric' });
        },
        save() {
            try {
                localStorage.setItem('boost-os-foss', JSON.stringify({
                    wall: this.wall,
                    fav: this.fav,
                    prefs: this.prefs,
                    apps: this.apps,
                    customFolders: this.customFolders,
                    folderAssignments: this.folderAssignments
                }));
            }
            catch (e) {
                this.error = 'Storage is full or unavailable. Changes may not persist.';
            }
        },
        setWall(url) {
            this.wallError = '';
            let im = new Image();
            im.onload = () => {
                this.prefs.custom = url;
                this.save();
            };
            im.onerror = () => this.wallError = 'Image could not load. Try a different image or upload a local file.';
            im.src = url;
        },
        wallpaper(e) {
            let f = e.target.files?.[0];
            if (!f)
                return;
            this.wallError = '';
            let r = new FileReader();
            r.onerror = () => this.wallError = 'Unable to read image';
            r.onload = () => {
                let im = new Image();
                im.onerror = () => this.wallError = 'Unsupported image format';
                im.onload = () => {
                    try {
                        let cv = document.createElement('canvas'), scale = Math.min(1, 1800 / Math.max(im.width, im.height));
                        cv.width = Math.max(1, Math.round(im.width * scale));
                        cv.height = Math.max(1, Math.round(im.height * scale));
                        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
                        this.prefs.custom = cv.toDataURL('image/jpeg', .82);
                        this.save();
                    }
                    catch (err) {
                        this.wallError = 'Unable to process image';
                    }
                };
                im.src = r.result;
            };
            r.readAsDataURL(f);
            e.target.value = '';
        },
        async findCity() {
            if (!this.cityQuery.trim())
                return;
            this.weatherStatus = 'Searching…';
            try {
                let r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&name=' + encodeURIComponent(this.cityQuery));
                if (!r.ok)
                    throw Error();
                this.places = (await r.json()).results || [];
                this.weatherStatus = this.places.length ? 'Select a location.' : 'No cities found.';
            }
            catch (e) {
                this.weatherStatus = 'City search unavailable.';
            }
        },
        setPlace(p) {
            this.prefs.place = { name: p.name, latitude: p.latitude, longitude: p.longitude };
            this.places = [];
            this.save();
            this.refreshWeather();
        },
        locate() {
            if (!navigator.geolocation) {
                this.weatherStatus = 'Location unavailable. Search for a city.';
                return;
            }
            this.weatherStatus = 'Requesting location…';
            navigator.geolocation.getCurrentPosition(p => this.setPlace({ name: 'My location', latitude: p.coords.latitude, longitude: p.coords.longitude }), () => this.weatherStatus = 'Location unavailable. Search for a city.', { timeout: 10000 });
        },
        toggle(n) {
            this.fav = this.fav.includes(n) ? this.fav.filter(x => x !== n) : [...this.fav, n];
            this.save();
        },
        choose(l) {
            this.query = '';
            if (l === '★') {
                this.screen = 'home';
                return;
            }
            this.active = l;
            this.screen = 'apps';
        },
        pick(e) {
            // Match the pointer to the nearest visible alphabet button.
            const buttons = [...e.currentTarget.querySelectorAll('button')];
            if (!buttons.length) return;
            this.index = buttons.reduce((best, button, index) => {
                const center = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
                return Math.abs(e.clientY - center(button)) < Math.abs(e.clientY - center(buttons[best])) ? index : best;
            }, 0);
            this.choose(this.letters[this.index]);
        },
        /* Application launching and editing */
        open(a) {
            if (!this.held && a.id === 'v26:Games') {
                this.showCollection('Games');
                return;
            }
            if (!this.held && ['boost:soundscape', 'boost:music'].includes(a.id)) {
                this.openMedia();
                return;
            }
            if (this.held) {
                this.held = false;
                return;
            }
            if (a.name === 'Settings' && !a.url) {
                this.screen = 'settings';
                return;
            }
            if (a.id === 'boost:camera') {
                this.launchTool('camera');
                return;
            }
            if (a.url?.startsWith('boost:')) {
                this.launchTool(a.url.slice(6));
                return;
            }
            if (a.url)
                window.open(a.url, '_blank', 'noopener,noreferrer');
        },
        beginHold(e, a) {
            this.cancelHold();
            this.held = false;
            this.origin = [e.clientX, e.clientY];
            this.hold = setTimeout(() => {
                this.held = true;
                this.editApp(a);
            }, 550);
        },
        moveHold(e) {
            if (this.origin && Math.hypot(e.clientX - this.origin[0], e.clientY - this.origin[1]) > 10)
                this.cancelHold();
        },
        cancelHold() {
            clearTimeout(this.hold);
            this.origin = null;
        },
        editApp(a) {
            this.cancelHold();
            this.error = '';
            this.editor = a ? { ...a, old: a.name, folder: this.folderAssignments[a.id] || '' } : {
                name: '',
                url: '',
                icon: '★',
                image: '',
                old: null
            };
        },
        validUrl(s) {
            if (this.catalog.some(a => a.url === s && s.startsWith('boost:')))
                return s;
            try {
                let u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
                return ['https:', 'http:'].includes(u.protocol) && u.hostname.includes('.') ? u.href : '';
            }
            catch (e) {
                return '';
            }
        },
        favicon() {
            let u = this.validUrl(this.editor.url.trim());
            if (!u || u.startsWith('boost:')) {
                this.error = 'Choose an external website first.';
                return;
            }
            this.editor.image = new URL('/favicon.ico', u).href;
        },
        uploadIcon(e) {
            let f = e.target.files[0];
            if (!f)
                return;
            let r = new FileReader();
            r.onload = () => {
                let im = new Image();
                im.onload = () => {
                    if (!this.editor)
                        return;
                    let cv = document.createElement('canvas');
                    cv.width = cv.height = 128;
                    let s = Math.min(128 / im.width, 128 / im.height);
                    cv.getContext('2d').drawImage(im, (128 - im.width * s) / 2, (128 - im.height * s) / 2, im.width * s, im.height * s);
                    this.editor.image = cv.toDataURL('image/png');
                };
                im.src = r.result;
            };
            r.readAsDataURL(f);
        },
        commit() {
            let d = this.editor, n = d.name.trim(), u = this.validUrl(d.url.trim());
            this.error = '';
            if (!n || (!u && !(d.old === 'Settings' && !d.url))) {
                this.error = 'Enter a name and valid website URL.';
                return;
            }
            if (this.apps.some(a => a.name.toLowerCase() === n.toLowerCase() && a.name !== d.old)) {
                this.error = 'That name is already in use.';
                return;
            }
            let base = this.catalog.find(x => x.url === u || x.url.replace(/\/$/, '') === u.replace(/\/$/, ''));
            if (!base) {
                base = {
                    id: d.id || 'custom:' + Date.now(),
                    url: u,
                    category: d.category || 'Utilities',
                    subcategory: 'Personal shortcut',
                    developer: 'Personal',
                    availability: 'Browser',
                    account: 'Unknown',
                    license: 'Unverified'
                };
            }
            if (this.apps.some(x => x.id === base.id && x.name !== d.old)) {
                this.error = 'This app is already installed.';
                return;
            }
            let a = {
                ...base,
                name: n,
                icon: d.icon || '★',
                image: d.image || ''
            };
            if (d.old) {
                this.apps = this.apps.map(x => x.name === d.old ? a : x);
                this.fav = this.fav.map(x => x === d.old ? n : x);
            }
            else
                this.apps.push(a);
            if (d.folder)
                this.folderAssignments[a.id] = d.folder;
            else
                delete this.folderAssignments[a.id];
            this.active = 'All';
            this.editor = null;
            this.save();
        },
        removeApp() {
            let n = this.editor.old;
            if (!n)
                return;
            if (!confirm('Remove ' + n + '?'))
                return;
            this.apps = this.apps.filter(a => a.name !== n);
            this.fav = this.fav.filter(x => x !== n);
            this.editor = null;
            this.save();
        },
        moveFavorite(n, delta) {
            let i = this.fav.indexOf(n), k = i + delta;
            if (i < 0 || k < 0 || k >= this.fav.length)
                return;
            [this.fav[i], this.fav[k]] = [this.fav[k], this.fav[i]];
            this.save();
        }
    };
}

// Expose the application factory to Alpine.js.
window.boost = boost;