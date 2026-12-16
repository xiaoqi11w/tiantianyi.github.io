document.addEventListener('DOMContentLoaded', () => {
    const homeScreen = document.getElementById('home-screen');
    if (!homeScreen) return;

    const storageKey = 'home-screen-customization-v1';
    const customization = {
        wallpaper: null,
        cardBackground: null,
        myAvatar: null,
        partnerAvatar: null
    };
    const appScreens = {
        important: ['anniversary-modal', '重要日'],
        mailbox: ['envelope-modal', '信箱'],
        moments: ['home-moments-modal', '朋友圈'],
        calendar: ['mood-modal', '日历'],
        cards: ['mochi-card-library-modal', '字卡库']
    };

    const notify = (message, type) => {
        if (typeof showNotification === 'function') showNotification(message, type || 'info');
    };

    const hideAppModal = modal => {
        if (!modal) return;
        if (modal._hideTimeout) {
            clearTimeout(modal._hideTimeout);
            modal._hideTimeout = null;
        }
        modal.classList.remove('home-app-screen');
        ['display', 'visibility', 'z-index', 'pointer-events'].forEach(property => modal.style.removeProperty(property));
        const content = modal.querySelector('.modal-content');
        if (content) {
            ['display', 'visibility', 'opacity', 'transform', 'z-index'].forEach(property => content.style.removeProperty(property));
        }
        if (modal.parentElement === document.getElementById('home-app-root')) {
            document.body.appendChild(modal);
        }
    };

    const persistCustomization = async () => {
        if (typeof localforage === 'undefined') {
            notify('图片已应用，但本地存储不可用，刷新后不会保留', 'warning');
            return;
        }
        try {
            await localforage.setItem(storageKey, customization);
        } catch (error) {
            console.error('[home-screen] 保存桌面设置失败:', error);
            notify('桌面图片保存失败，请检查浏览器存储空间', 'warning');
        }
    };

    const applyCustomization = () => {
        if (customization.wallpaper) {
            homeScreen.style.setProperty('--home-wallpaper', `url("${customization.wallpaper}")`);
        }
        if (customization.cardBackground) {
            document.getElementById('couple-desktop-card').style.backgroundImage =
                `linear-gradient(180deg, rgba(0,0,0,0.12), transparent 35%, rgba(0,0,0,0.24)), url("${customization.cardBackground}")`;
        }
        [
            ['myAvatar', 'me'],
            ['partnerAvatar', 'partner']
        ].forEach(([key, target]) => {
            const input = document.querySelector(`.couple-avatar-input[data-avatar="${target}"]`);
            const avatar = input && input.closest('.couple-avatar-upload');
            const image = avatar && avatar.querySelector('img');
            const placeholder = avatar && avatar.querySelector('.couple-avatar-placeholder');
            if (image && placeholder && customization[key]) {
                image.src = customization[key];
                image.hidden = false;
                placeholder.hidden = true;
            }
        });
    };

    const compressImage = file => new Promise((resolve, reject) => {
        if (!file.type.startsWith('image/')) {
            reject(new Error('请选择图片文件'));
            return;
        }
        if (file.size > 20 * 1024 * 1024) {
            reject(new Error('图片不能超过 20MB'));
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.onload = () => {
            const image = new Image();
            image.onerror = () => reject(new Error('无法识别这张图片'));
            image.onload = () => {
                const maxDimension = 1800;
                const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                const context = canvas.getContext('2d');
                if (!context) {
                    reject(new Error('当前浏览器无法处理图片'));
                    return;
                }
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            image.src = reader.result;
        };
        reader.readAsDataURL(file);
    });

    const bindImageInput = (input, key) => {
        if (!input) return;
        input.addEventListener('change', async () => {
            const file = input.files && input.files[0];
            if (!file) return;
            try {
                customization[key] = await compressImage(file);
                applyCustomization();
                await persistCustomization();
                notify('图片已更新', 'success');
            } catch (error) {
                console.error('[home-screen] 处理上传图片失败:', error);
                notify(error.message || '图片处理失败，请重试', 'warning');
            } finally {
                input.value = '';
            }
        });
    };

    const wallpaperInput = document.getElementById('home-wallpaper-input');
    const cardBackgroundInput = document.getElementById('couple-card-background-input');
    document.getElementById('home-wallpaper-button').addEventListener('click', () => wallpaperInput.click());
    document.getElementById('couple-card-background-button').addEventListener('click', () => cardBackgroundInput.click());
    bindImageInput(wallpaperInput, 'wallpaper');
    bindImageInput(cardBackgroundInput, 'cardBackground');
    document.querySelectorAll('.couple-avatar-input').forEach(input => bindImageInput(
        input,
        input.dataset.avatar === 'me' ? 'myAvatar' : 'partnerAvatar'
    ));

    const updateNamesAndDate = () => {
        const myName = document.getElementById('my-name');
        const partnerName = document.getElementById('partner-name');
        document.getElementById('home-my-name').textContent = myName ? myName.textContent.trim() || '我' : '我';
        document.getElementById('home-partner-name').textContent = partnerName ? partnerName.textContent.trim() || '梦角' : '梦角';
        document.getElementById('home-date').textContent = new Intl.DateTimeFormat('zh-CN', {
            month: 'long',
            day: 'numeric',
            weekday: 'long'
        }).format(new Date());
    };

    const enterChat = () => {
        document.body.classList.remove('home-screen-active');
        document.body.classList.add('chat-screen-active');
    };

    const returnHome = () => {
        Object.keys(appScreens).forEach(app => {
            hideAppModal(document.getElementById(appScreens[app][0]));
        });
        const musicScreen = document.getElementById('home-music-screen');
        if (musicScreen) musicScreen.style.removeProperty('display');
        document.body.classList.remove('chat-screen-active');
        document.body.classList.remove('home-app-active', 'home-music-active');
        document.body.classList.add('home-screen-active');
        updateNamesAndDate();
    };

    const openModalScreen = (modalId, title) => {
        Object.keys(appScreens).forEach(app => {
            hideAppModal(document.getElementById(appScreens[app][0]));
        });
        const musicScreen = document.getElementById('home-music-screen');
        if (musicScreen) musicScreen.style.removeProperty('display');
        const modal = document.getElementById(modalId);
        const content = modal && modal.querySelector('.modal-content');
        if (!modal || !content) throw new Error(`找不到${title}界面`);
        const appRoot = document.getElementById('home-app-root');
        if (!appRoot) throw new Error('桌面应用容器未加载');
        if (modal._hideTimeout) {
            clearTimeout(modal._hideTimeout);
            modal._hideTimeout = null;
        }
        let toolbar = content.querySelector('.home-app-toolbar');
        if (!toolbar) {
            toolbar = document.createElement('div');
            toolbar.className = 'home-app-toolbar';
            toolbar.innerHTML = `<button type="button" class="home-app-back" data-home-back aria-label="返回桌面"><i class="fas fa-arrow-left"></i></button><span></span><span class="home-app-toolbar-spacer"></span>`;
            content.insertBefore(toolbar, content.firstChild);
        }
        toolbar.querySelector('span').textContent = title;
        modal.classList.add('home-app-screen');
        appRoot.appendChild(modal);
        modal.style.display = 'flex';
        modal.style.setProperty('visibility', 'visible', 'important');
        modal.style.setProperty('z-index', '1000001', 'important');
        modal.style.setProperty('pointer-events', 'auto', 'important');
        content.style.setProperty('display', 'flex', 'important');
        content.style.setProperty('visibility', 'visible', 'important');
        content.style.setProperty('opacity', '1', 'important');
        content.style.setProperty('transform', 'none', 'important');
        content.style.setProperty('z-index', '1000002', 'important');
        document.body.classList.remove('home-screen-active', 'chat-screen-active', 'home-music-active');
        document.body.classList.add('home-app-active');
    };

    const openMusicScreen = async () => {
        const screen = document.getElementById('home-music-screen');
        const player = document.getElementById('player');
        const content = screen && screen.querySelector('.home-music-content');
        if (!screen || !player || !content) throw new Error('音乐播放器界面不可用');
        Object.keys(appScreens).forEach(app => {
            hideAppModal(document.getElementById(appScreens[app][0]));
        });
        document.body.classList.remove('home-screen-active', 'chat-screen-active', 'home-app-active');
        document.body.classList.add('home-music-active');
        settings.musicPlayerEnabled = true;
        const playerToggle = document.getElementById('home-music-player-toggle');
        if (playerToggle) playerToggle.setAttribute('aria-checked', 'true');
        if (typeof throttledSaveData === 'function') throttledSaveData();
        player.classList.add('visible');
        player.classList.remove('collapsed');
        if (typeof window.initMusicPlayer === 'function') {
            try {
                await window.initMusicPlayer();
            } catch (error) {
                console.error('[home-screen] 音乐播放器初始化失败:', error);
                notify(`播放器初始化失败：${error.message || '未知错误'}`, 'warning');
            }
        } else {
            console.error('[home-screen] 音乐播放器初始化入口未加载');
            notify('播放器尚未加载，请刷新页面后重试', 'warning');
        }
    };

    const openHomeApp = async app => {
        try {
            switch (app) {
                case 'important':
                    if (typeof renderAnniversariesList !== 'function') throw new Error('重要日模块不可用');
                    renderAnniversariesList();
                    if (typeof window.switchAnnDataTab === 'function') window.switchAnnDataTab('card');
                    openModalScreen(...appScreens.important);
                    break;
                case 'mailbox':
                    await loadEnvelopeData();
                    await checkEnvelopeStatus();
                    const envelopeInterval = document.getElementById('env-reply-interval-hours');
                    if (envelopeInterval) envelopeInterval.value = localStorage.getItem('envelopeReplyIntervalHours') || '10';
                    currentEnvTab = 'outbox';
                    document.getElementById('env-tab-outbox').classList.add('active');
                    document.getElementById('env-tab-inbox').classList.remove('active');
                    document.getElementById('env-outbox-section').style.display = 'block';
                    document.getElementById('env-inbox-section').style.display = 'none';
                    document.getElementById('env-compose-form').style.display = 'none';
                    document.getElementById('env-main-close-btn').style.display = 'flex';
                    renderEnvelopeLists();
                    openModalScreen(...appScreens.mailbox);
                    break;
                case 'moments':
                    await loadMoments();
                    openModalScreen(...appScreens.moments);
                    break;
                case 'chat':
                    returnHome();
                    document.body.classList.remove('home-screen-active');
                    enterChat();
                    break;
                case 'music':
                    await openMusicScreen();
                    break;
                case 'calendar':
                    if (typeof renderMoodCalendar !== 'function') throw new Error('日历模块不可用');
                    if (typeof window.updateDynamicNames === 'function') window.updateDynamicNames();
                    renderMoodCalendar();
                    openModalScreen(...appScreens.calendar);
                    break;
                case 'cards':
                    if (typeof window.initMochiCardLibrary !== 'function') throw new Error('字卡库模块不可用');
                    window.initMochiCardLibrary();
                    openModalScreen(...appScreens.cards);
                    break;
                default:
                    throw new Error(`未知桌面应用：${app}`);
            }
        } catch (error) {
            console.error(`[home-screen] 打开${app}失败:`, error);
            notify(`打开${app}失败，请稍后重试`, 'warning');
        }
    };

    document.querySelectorAll('[data-home-app]').forEach(button => {
        button.addEventListener('click', () => openHomeApp(button.dataset.homeApp));
    });
    document.getElementById('home-music-settings')?.addEventListener('click', () => {
        document.getElementById('home-music-player-toggle')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.getElementById('home-music-player-toggle')?.focus();
    });

    const backToHome = event => {
        if (event) event.preventDefault();
        document.getElementById('playlist')?.classList.remove('active');
        if (document.body.classList.contains('home-music-active')) {
            document.getElementById('player')?.classList.add('collapsed');
        }
        returnHome();
    };
    document.getElementById('home-back-btn').addEventListener('click', backToHome);
    document.addEventListener('click', event => {
        if (event.target.closest('[data-home-back]')) backToHome(event);
        if (
            document.body.classList.contains('home-app-active') &&
            event.target.closest('#close-anniversary-modal, #cancel-envelope, #close-home-moments, #close-mood')
        ) {
            backToHome(event);
        }
    });

    const momentsStorageKey = 'home-moments-v1';
    const momentsData = { items: [], intervalHours: 6, nextPartnerPostAt: 0, cover: '' };
    const momentsFeed = document.getElementById('home-moments-feed');
    let momentsImage = '';
    let momentsTimer = null;
    let momentsLoaded = false;
    const escapeHTML = value => String(value || '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
    const getMomentsCardPool = () => {
        let disabled = new Set();
        try {
            disabled = new Set(JSON.parse(localStorage.getItem('disabledReplyItems') || '[]'));
        } catch (error) {
            console.warn('[home-screen] 读取字卡屏蔽列表失败:', error);
        }
        (window.customReplyGroups || []).forEach(group => {
            if (group.disabled && Array.isArray(group.items)) group.items.forEach(item => disabled.add(item));
        });
        const customPool = (customReplies || []).map(text => String(text || '').trim()).filter(text => text && !disabled.has(text));
        const systemPool = typeof window.getMochiSystemReplyPool === 'function' ? window.getMochiSystemReplyPool() : [];
        if (!systemPool.length) return customPool;
        if (!customPool.length) return systemPool;
        const replySettings = typeof window.getMochiReplySettings === 'function' ? window.getMochiReplySettings() : {};
        const customProbability = Math.max(0, Math.min(100, Number(replySettings.defaultCardProbability) || 0));
        return Math.random() < customProbability / 100 ? customPool : systemPool;
    };
    const saveMomentsData = async () => {
        try {
            await localforage.setItem(momentsStorageKey, momentsData);
        } catch (error) {
            console.error('[home-screen] 保存朋友圈失败:', error);
            notify('朋友圈保存失败，请检查本地存储空间', 'warning');
            throw error;
        }
    };
    const formatMomentTime = timestamp => new Intl.DateTimeFormat('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(new Date(timestamp));
    const renderMoments = () => {
        if (!momentsFeed) return;
        const myName = document.getElementById('my-name')?.textContent.trim() || '我';
        const partnerName = document.getElementById('partner-name')?.textContent.trim() || '梦角';
        const myAvatar = customization.myAvatar;
        const partnerAvatar = customization.partnerAvatar;
        const items = [...momentsData.items].sort((a, b) => b.createdAt - a.createdAt);
        if (!items.length) {
            momentsFeed.innerHTML = '<div class="home-moments-empty">还没有动态，TA 会按你设置的间隔分享生活。<br><br>可以先发布第一条动态。</div>';
            return;
        }
        momentsFeed.innerHTML = items.map(post => {
            const isMine = post.author === 'me';
            const liked = (post.likes || []).includes('me');
            const avatar = isMine ? myAvatar : partnerAvatar;
            const author = isMine ? myName : partnerName;
            const comments = (post.comments || []).map(comment =>
                `<div class="home-moment-comment"><strong>${escapeHTML(comment.author === 'me' ? myName : partnerName)}：</strong>${escapeHTML(comment.text)}</div>`
            ).join('');
            return `<article class="home-moment-card" data-moment-id="${escapeHTML(post.id)}">
                <div class="home-moment-avatar">${avatar ? `<img src="${avatar}" alt="">` : '<i class="fas fa-user"></i>'}</div>
                <div class="home-moment-body">
                    <div class="home-moment-author">${escapeHTML(author)}</div>
                    <div class="home-moment-time">${escapeHTML(formatMomentTime(post.createdAt))}</div>
                    <div class="home-moment-text">${escapeHTML(post.text)}</div>
                    ${post.image ? `<img class="home-moment-image" src="${post.image}" alt="动态图片">` : ''}
                    <div class="home-moment-actions">
                        <button type="button" class="${liked ? 'is-liked' : ''}" data-moment-action="like" data-moment-id="${escapeHTML(post.id)}"><i class="fas fa-heart"></i> ${post.likes?.length || 0}</button>
                        <button type="button" data-moment-action="focus-comment" data-moment-id="${escapeHTML(post.id)}"><i class="fas fa-comment"></i> 评论</button>
                    </div>
                    ${comments ? `<div class="home-moment-comments">${comments}</div>` : ''}
                    <form class="home-moment-comment-form" data-moment-comment="${escapeHTML(post.id)}">
                        <input type="text" maxlength="240" placeholder="写下评论…" aria-label="评论内容" required>
                        <button type="submit">发送</button>
                    </form>
                </div>
            </article>`;
        }).join('');
    };
    const appendPartnerReaction = async (postId, commentText) => {
        const cardPool = getMomentsCardPool();
        const post = momentsData.items.find(item => item.id === postId);
        if (!post) return;
        post.likes = Array.isArray(post.likes) ? post.likes : [];
        post.comments = Array.isArray(post.comments) ? post.comments : [];
        if (post.author === 'me' && !post.likes.includes('partner')) post.likes.push('partner');
        if (commentText && cardPool.length && !(post.comments || []).some(comment => comment.author === 'partner' && comment.text === commentText)) {
            post.comments.push({
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                author: 'partner',
                text: commentText,
                createdAt: Date.now()
            });
        }
        await saveMomentsData();
        renderMoments();
        if (!cardPool.length) notify('对方的点赞已更新；自动回复评论需要先在字卡库中添加可用内容', 'warning');
    };
    const schedulePartnerMoment = () => {
        if (momentsTimer) clearInterval(momentsTimer);
        momentsTimer = window.setInterval(async () => {
            if (!momentsData.nextPartnerPostAt || Date.now() < momentsData.nextPartnerPostAt) return;
            try {
                const cardPool = getMomentsCardPool();
                if (!cardPool.length) {
                    momentsData.nextPartnerPostAt = Date.now() + momentsData.intervalHours * 60 * 60 * 1000;
                    await saveMomentsData();
                    notify('对方发动态需要先在字卡库中添加可用字卡', 'warning');
                    return;
                }
                const text = cardPool[Math.floor(Math.random() * cardPool.length)];
                momentsData.items.push({
                    id: `partner_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    author: 'partner',
                    text,
                    image: '',
                    createdAt: Date.now(),
                    likes: [],
                    comments: []
                });
                momentsData.nextPartnerPostAt = Date.now() + momentsData.intervalHours * 60 * 60 * 1000;
                await saveMomentsData();
                renderMoments();
                notify('梦角发布了一条新动态', 'info');
            } catch (error) {
                console.error('[home-screen] 自动发布朋友圈失败:', error);
                notify('对方动态发布失败', 'warning');
            }
        }, 30000);
    };
    window.getHomeMomentsIntervalHours = () => momentsData.intervalHours;
    window.setHomeMomentsIntervalHours = async value => {
        if (!momentsLoaded) await loadMoments();
        if (!momentsLoaded) throw new Error('朋友圈数据未加载，无法保存间隔设置');
        const intervalHours = Math.max(1, Math.min(168, Math.floor(Number(value) || 6)));
        momentsData.intervalHours = intervalHours;
        momentsData.nextPartnerPostAt = Date.now() + intervalHours * 60 * 60 * 1000;
        const interval = document.getElementById('home-moments-interval');
        if (interval) interval.value = String(intervalHours);
        await saveMomentsData();
        schedulePartnerMoment();
    };
    const loadMoments = async () => {
        try {
            const saved = await localforage.getItem(momentsStorageKey);
            if (saved && typeof saved === 'object') {
                momentsData.items = Array.isArray(saved.items) ? saved.items.filter(item => item && typeof item === 'object').map(item => ({
                    id: String(item.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
                    author: item.author === 'partner' ? 'partner' : 'me',
                    text: String(item.text || ''),
                    image: typeof item.image === 'string' ? item.image : '',
                    createdAt: Number(item.createdAt) || Date.now(),
                    likes: Array.isArray(item.likes) ? item.likes : [],
                    comments: Array.isArray(item.comments) ? item.comments.filter(comment => comment && typeof comment === 'object') : []
                })) : [];
                momentsData.intervalHours = Number(saved.intervalHours) || 6;
                momentsData.nextPartnerPostAt = Number(saved.nextPartnerPostAt) || 0;
                momentsData.cover = typeof saved.cover === 'string' ? saved.cover : '';
            }
            if (!momentsData.nextPartnerPostAt) {
                momentsData.nextPartnerPostAt = Date.now() + momentsData.intervalHours * 60 * 60 * 1000;
                await saveMomentsData();
            }
            const interval = document.getElementById('home-moments-interval');
            if (interval) interval.value = String(momentsData.intervalHours);
            const cover = document.getElementById('home-moments-cover');
            if (cover && momentsData.cover) cover.style.backgroundImage = `linear-gradient(180deg,rgba(0,0,0,.08) 30%,rgba(0,0,0,.55)),url("${momentsData.cover}")`;
            document.getElementById('home-moments-profile-name').textContent =
                document.getElementById('my-name')?.textContent.trim() || '我';
            const profileAvatar = document.getElementById('home-moments-avatar');
            profileAvatar.innerHTML = customization.myAvatar
                ? `<img src="${customization.myAvatar}" alt="">`
                : '<i class="fas fa-user"></i>';
            renderMoments();
            schedulePartnerMoment();
            momentsLoaded = true;
        } catch (error) {
            console.error('[home-screen] 读取朋友圈失败:', error);
            if (momentsFeed) momentsFeed.innerHTML = '<div class="home-moments-empty">朋友圈加载失败，请检查浏览器本地存储后重试。</div>';
            notify('朋友圈加载失败', 'warning');
        }
    };
    const momentsComposeToggle = document.getElementById('home-moments-compose-toggle');
    const momentsCompose = document.getElementById('home-moments-compose');
    momentsComposeToggle.addEventListener('click', () => {
        momentsCompose.hidden = !momentsCompose.hidden;
        if (!momentsCompose.hidden) document.getElementById('home-moments-text').focus();
    });
    document.getElementById('home-moments-interval').addEventListener('change', async event => {
        momentsData.intervalHours = Number(event.target.value) || 6;
        momentsData.nextPartnerPostAt = Date.now() + momentsData.intervalHours * 60 * 60 * 1000;
        try {
            await saveMomentsData();
            notify('对方发动态间隔已更新', 'success');
        } catch (error) {
            console.error('[home-screen] 保存朋友圈间隔失败:', error);
            notify('保存朋友圈间隔失败', 'warning');
        }
    });
    document.getElementById('home-moments-compose').addEventListener('submit', async event => {
        event.preventDefault();
        const textInput = document.getElementById('home-moments-text');
        const text = textInput.value.trim();
        if (!text) return;
        const post = {
            id: `me_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            author: 'me',
            text,
            image: momentsImage,
            createdAt: Date.now(),
            likes: [],
            comments: []
        };
        momentsData.items.push(post);
        try {
            await saveMomentsData();
            renderMoments();
            textInput.value = '';
            momentsImage = '';
            document.getElementById('home-moments-image-name').textContent = '';
            document.getElementById('home-moments-image-input').value = '';
            momentsCompose.hidden = true;
            window.setTimeout(() => {
                appendPartnerReaction(post.id, getMomentsCardPool()[Math.floor(Math.random() * getMomentsCardPool().length)] || '')
                    .catch(error => {
                        console.error('[home-screen] 对方动态互动失败:', error);
                        notify('对方动态互动失败', 'warning');
                    });
            }, 900);
            notify('动态已发布', 'success');
        } catch (error) {
            console.error('[home-screen] 发布动态失败:', error);
        }
    });
    document.getElementById('home-moments-image-input').addEventListener('change', async event => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        try {
            momentsImage = await compressImage(file);
            document.getElementById('home-moments-image-name').textContent = file.name;
        } catch (error) {
            console.error('[home-screen] 处理动态图片失败:', error);
            notify(error.message || '图片处理失败', 'warning');
            event.target.value = '';
        }
    });
    const momentsCoverInput = document.getElementById('home-moments-cover-input');
    document.getElementById('home-moments-cover-change').addEventListener('click', () => momentsCoverInput.click());
    momentsCoverInput.addEventListener('change', async event => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        try {
            momentsData.cover = await compressImage(file);
            document.getElementById('home-moments-cover').style.backgroundImage =
                `linear-gradient(180deg,rgba(0,0,0,.08) 30%,rgba(0,0,0,.55)),url("${momentsData.cover}")`;
            await saveMomentsData();
        } catch (error) {
            console.error('[home-screen] 更新朋友圈背景失败:', error);
            notify(error.message || '朋友圈背景保存失败', 'warning');
        } finally {
            event.target.value = '';
        }
    });
    document.getElementById('env-save-reply-interval').addEventListener('click', () => {
        const input = document.getElementById('env-reply-interval-hours');
        const hours = Number(input.value);
        if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
            notify('来信间隔请设置为 1 到 720 小时', 'warning');
            return;
        }
        try {
            localStorage.setItem('envelopeReplyIntervalHours', String(hours));
            const info = document.getElementById('env-reply-time-info');
            if (info) info.textContent = `对方将在 ${hours} 小时后回信，内容从可用字卡中抽取`;
            notify('来信间隔已保存；之后寄出的信将使用此间隔', 'success');
        } catch (error) {
            console.error('[home-screen] 保存来信间隔失败:', error);
            notify('保存来信间隔失败', 'warning');
        }
    });
    momentsFeed.addEventListener('click', event => {
        const button = event.target.closest('[data-moment-action]');
        if (!button) return;
        const post = momentsData.items.find(item => item.id === button.dataset.momentId);
        if (!post) return;
        if (button.dataset.momentAction === 'focus-comment') {
            button.closest('.home-moment-body')?.querySelector('.home-moment-comment-form input')?.focus();
            return;
        }
        if (button.dataset.momentAction === 'like') {
            post.likes = Array.isArray(post.likes) ? post.likes : [];
            if (post.likes.includes('me')) post.likes = post.likes.filter(like => like !== 'me');
            else post.likes.push('me');
            saveMomentsData().then(renderMoments).catch(error => {
                console.error('[home-screen] 保存点赞失败:', error);
                notify('点赞保存失败', 'warning');
            });
        }
    });
    momentsFeed.addEventListener('submit', async event => {
        const form = event.target.closest('[data-moment-comment]');
        if (!form) return;
        event.preventDefault();
        const input = form.querySelector('input');
        const text = input.value.trim();
        const post = momentsData.items.find(item => item.id === form.dataset.momentComment);
        if (!post || !text) return;
        post.comments = Array.isArray(post.comments) ? post.comments : [];
        post.comments.push({ id: `${Date.now()}`, author: 'me', text, createdAt: Date.now() });
        try {
            await saveMomentsData();
            renderMoments();
            const cardPool = getMomentsCardPool();
            const reply = cardPool[Math.floor(Math.random() * cardPool.length)];
            if (reply) window.setTimeout(() => appendPartnerReaction(post.id, reply).catch(error => {
                console.error('[home-screen] 保存对方评论失败:', error);
                notify('对方评论保存失败', 'warning');
            }), 900);
            else notify('对方无法回复：请先在字卡库中添加可用内容', 'warning');
        } catch (error) {
            console.error('[home-screen] 发表评论失败:', error);
            notify('评论保存失败', 'warning');
        }
    });

    if (typeof localforage !== 'undefined') {
        localforage.getItem(storageKey).then(saved => {
            if (saved && typeof saved === 'object') Object.assign(customization, saved);
            applyCustomization();
        }).catch(error => {
            console.error('[home-screen] 读取桌面设置失败:', error);
            notify('读取桌面图片设置失败', 'warning');
        });
    }

    updateNamesAndDate();
    loadMoments();
    window.setInterval(updateNamesAndDate, 60000);
});
