(function () {
    'use strict';

    const PAGE_SIZE = 80;
    const DEFAULT_REPLY_SETTINGS = {
        systemCardsEnabled: true,
        defaultCardProbability: 50,
        dictionarySpellingEnabled: false,
        dictionarySpellingProbability: 25,
        dictionaryWordMin: 2,
        dictionaryWordMax: 5,
        stickerReplyProbability: 20,
        emojiReplyProbability: 20,
        mailboxReplyIntervalHours: 10,
        momentsIntervalHours: 6
    };
    const SETTING_CATEGORIES = [
        { id: 'chat', label: '聊天' },
        { id: 'group', label: '群聊' },
        { id: 'mailbox', label: '信箱' },
        { id: 'moments', label: '朋友圈' },
        { id: 'checkin', label: '查岗' },
        { id: 'other', label: '其他' }
    ];
    const INTERACTION_LABELS = {
        kaomoji: '颜文字',
        emoji: '表情',
        touch: '互动',
        interact: '动作'
    };
    const FEATURE_CATEGORIES = {
        sync: 'TA 此刻',
        reach: '悄悄话与触感',
        water: '喝水提醒',
        piggy: '小猪存钱罐',
        eat: '吃饭提醒',
        period: '生理期关怀',
        room: '房间互动',
        cjian: '查岗互动',
        drift: 'TA 的话',
        deskcheck: '跨桌面查岗',
        music: '音乐互动',
        fish: '摸鱼互动',
        garden: '花园互动'
    };
    const FEATURE_TRIGGERS = {
        sync: /在吗|在不在|你在干嘛|在做什么|此刻|现在呢/,
        reach: /摸摸|贴贴|抱抱|触碰|触感|悄悄话|靠近/,
        water: /喝水|水杯|口渴|喝口水/,
        piggy: /存钱|小猪|攒钱|取钱|零钱/,
        eat: /吃饭|吃什么|吃了吗|午饭|晚饭|饿了/,
        period: /生理期|月经|痛经|姨妈/,
        room: /房间|卧室|床边|桌面/,
        cjian: /查岗|在哪|到哪了|到家了吗/,
        deskcheck: /查岗|你在干嘛|在做什么/,
        music: /音乐|听歌|歌曲/,
        fish: /摸鱼|偷懒|休息一下/,
        garden: /花园|种花|浇水|花开/
    };
    const MY_POKE_PRESETS = [
        '拍了拍对方的头',
        '戳了戳对方的脸颊',
        '抱住了对方',
        '给对方比了个心',
        '牵起了对方的手',
        '看着对方发呆'
    ];

    let catalog = null;
    let activeCategory = 'custom';
    let activeSettingCategory = 'chat';
    let visibleCount = PAGE_SIZE;
    let editingCardId = null;
    let editingCustomCard = false;
    let showOnlyDuplicateCustomCards = false;

    const getAppSettings = () => {
        if (typeof settings === 'undefined' || !settings) throw new Error('应用设置尚未加载');
        return settings;
    };

    const getReplySettings = () => ({
        ...DEFAULT_REPLY_SETTINGS,
        ...(getAppSettings().mochiReplySettings || {})
    });

    const getLibraryState = () => {
        const appSettings = getAppSettings();
        const saved = appSettings.mochiCardLibrary || {};
        return {
            enabled: saved.enabled !== false,
            categoryEnabled: saved.categoryEnabled || {},
            groupDisabled: saved.groupDisabled || {},
            disabled: saved.disabled || {},
            edits: saved.edits || {},
            customCards: Array.isArray(saved.customCards) ? saved.customCards : [],
            legacyReplyCardsImported: saved.legacyReplyCardsImported === true
        };
    };

    const saveState = () => {
        const appSettings = getAppSettings();
        appSettings.mochiCardLibrary = libraryState;
        appSettings.mochiReplySettings = replySettings;
        if (typeof throttledSaveData === 'function') throttledSaveData();
    };

    let libraryState = null;
    let replySettings = null;

    const cardText = card => {
        const edited = libraryState.edits[card.id];
        return typeof edited === 'string' ? edited : card.text;
    };

    const getCardText = item => {
        if (typeof item === 'string') return item.trim();
        if (!item || typeof item !== 'object') return '';
        const value = item.text || item.content || item.c || item.reply;
        if (Array.isArray(value)) return value.map(part => String(part || '').trim()).filter(Boolean).join(' / ');
        return typeof value === 'string' ? value.trim() : '';
    };

    const normalizeCardText = value => {
        const text = getCardText(value);
        if (typeof normalizeStringStrict === 'function') return normalizeStringStrict(text);
        return text.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
    };

    const getBaseReplyTexts = () =>
        typeof CONSTANTS !== 'undefined' && Array.isArray(CONSTANTS.REPLY_MESSAGES)
            ? CONSTANTS.REPLY_MESSAGES
            : [];

    const mergeLegacyReplyCards = () => {
        const seen = new Set(getBaseReplyTexts().map(normalizeCardText).filter(Boolean));
        libraryState.customCards.forEach(card => {
            const normalized = normalizeCardText(card);
            if (normalized) seen.add(normalized);
        });
        const legacyCards = typeof customReplies !== 'undefined' && Array.isArray(customReplies)
            ? customReplies
            : [];
        const imported = [];
        legacyCards.forEach(value => {
            const text = getCardText(value);
            const normalized = normalizeCardText(text);
            if (!normalized || seen.has(normalized)) return;
            seen.add(normalized);
            imported.push({
                id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                text
            });
        });
        libraryState.customCards.push(...imported);
        return imported.length;
    };

    const getDuplicateCustomCardIds = () => {
        const seen = new Set(getBaseReplyTexts().map(normalizeCardText).filter(Boolean));
        const duplicateIds = new Set();
        libraryState.customCards.forEach(card => {
            const normalized = normalizeCardText(card);
            if (!normalized || seen.has(normalized)) {
                duplicateIds.add(String(card.id));
            } else {
                seen.add(normalized);
            }
        });
        return duplicateIds;
    };

    const removeDuplicateCustomCards = () => {
        const duplicateIds = getDuplicateCustomCardIds();
        libraryState.customCards = libraryState.customCards.filter(card => !duplicateIds.has(String(card.id)));
        return duplicateIds.size;
    };

    const normalizePairGroups = (source, categoryId) => {
        if (!Array.isArray(source)) return [];
        return source.map((entry, groupIndex) => {
            const name = Array.isArray(entry) ? String(entry[0] || `分组 ${groupIndex + 1}`) : `分组 ${groupIndex + 1}`;
            const items = Array.isArray(entry) && Array.isArray(entry[1]) ? entry[1] : [];
            return {
                id: `${categoryId}-group-${groupIndex}`,
                name,
                cards: items.map((item, cardIndex) => ({
                    id: `${categoryId}-${groupIndex}-${cardIndex}`,
                    text: getCardText(item)
                })).filter(card => card.text)
            };
        }).filter(group => group.cards.length);
    };

    const normalizeObjectGroups = (source, categoryId, prefix) => {
        if (!source || typeof source !== 'object') return [];
        return Object.entries(source).flatMap(([parentName, value]) => {
            if (!Array.isArray(value)) return [];
            return value.map((entry, groupIndex) => {
                const groupName = entry && typeof entry === 'object'
                    ? String(entry.group || entry.name || `${parentName} ${groupIndex + 1}`)
                    : `${parentName} ${groupIndex + 1}`;
                const items = entry && Array.isArray(entry.cards) ? entry.cards : [];
                return {
                    id: `${categoryId}-${parentName}-${groupIndex}`,
                    name: `${prefix}${groupName}`,
                    cards: items.map((item, cardIndex) => ({
                        id: `${categoryId}-${parentName}-${groupIndex}-${cardIndex}`,
                        text: getCardText(item)
                    })).filter(card => card.text)
                };
            }).filter(group => group.cards.length);
        });
    };

    const normalizeExistingGroups = (categoryId, items, sourceGroups, getCard) => {
        const groups = [];
        const assigned = new Set();
        (Array.isArray(sourceGroups) ? sourceGroups : []).forEach((sourceGroup, groupIndex) => {
            const groupItems = Array.isArray(sourceGroup.items) ? sourceGroup.items : [];
            const cards = groupItems.flatMap(item => {
                const index = items.indexOf(item);
                if (index < 0 || assigned.has(index)) return [];
                assigned.add(index);
                return [getCard(item, index)];
            });
            if (cards.length) groups.push({
                id: `${categoryId}-group-${groupIndex}`,
                name: String(sourceGroup.name || `分组 ${groupIndex + 1}`),
                sourceDisabled: !!sourceGroup.disabled,
                sourceGroup,
                cards
            });
        });
        const ungrouped = items.flatMap((item, index) => assigned.has(index) ? [] : [getCard(item, index)]);
        if (ungrouped.length) groups.unshift({
            id: `${categoryId}-ungrouped`,
            name: '未分组',
            cards: ungrouped
        });
        return groups;
    };

    const buildCatalog = () => {
        const source = window.DEFAULT_CARD_DATA;
        if (!source || !Array.isArray(source.main) || !Array.isArray(source.dict_ext)) {
            throw new Error('Mochi 字卡数据没有完整加载，请检查 js/mochi 数据文件');
        }

        const interactions = ['kaomoji', 'emoji', 'touch', 'interact'].flatMap(key => {
            return normalizePairGroups(source[key], 'interactions').map(group => ({
                ...group,
                id: `${key}-${group.id}`,
                name: `${INTERACTION_LABELS[key]} · ${group.name}`,
                cards: group.cards.map((card, index) => ({ ...card, id: `${key}-${card.id}-${index}` }))
            }));
        });

        const checkinCards = Array.isArray(window.MOCHI_CHECKIN_CARDS) ? window.MOCHI_CHECKIN_CARDS : [];
        const checkinGroupsMap = new Map();
        checkinCards.forEach((question, index) => {
            const categoryKey = String(question.cat || 'checkin');
            const groupName = categoryKey === 'single' ? '单人查岗' : categoryKey === 'couple' ? '双人查岗' : '查岗问答';
            if (!checkinGroupsMap.has(categoryKey)) {
                checkinGroupsMap.set(categoryKey, {
                    id: `checkin-${categoryKey}`,
                    name: groupName,
                    cards: []
                });
            }
            const options = Array.isArray(question.options) ? question.options : [];
            const details = options.map(option => {
                const replies = Array.isArray(option.reply) ? option.reply.join(' / ') : '';
                return `${String(option.t || '')}${replies ? `：${replies}` : ''}`;
            });
            const text = [String(question.text || ''), ...details].filter(Boolean).join('\n');
            if (text) checkinGroupsMap.get(categoryKey).cards.push({
                id: `checkin-${question.id || index}`,
                text
            });
        });
        const checkinGroups = Array.from(checkinGroupsMap.values()).filter(group => group.cards.length);

        const moodGroups = normalizeObjectGroups(window.MOOD_FOLLOWUP_DATA, 'mood', '');
        const taMoodCards = window.TA_MOOD_DATA && Array.isArray(window.TA_MOOD_DATA.cards)
            ? window.TA_MOOD_DATA.cards
            : [];
        const taMoodGroupsMap = new Map();
        taMoodCards.forEach((card, index) => {
            const groupName = String(card.group || '心情卡');
            if (!taMoodGroupsMap.has(groupName)) taMoodGroupsMap.set(groupName, []);
            const text = getCardText(card);
            if (text) taMoodGroupsMap.get(groupName).push({ id: `ta-mood-${index}`, text });
        });
        const taMoodGroups = Array.from(taMoodGroupsMap.entries()).map(([name, cards], index) => ({
            id: `ta-mood-group-${index}`,
            name,
            cards
        }));
        const existingPokes = typeof customPokes !== 'undefined' && Array.isArray(customPokes) ? customPokes : [];
        const myStickers = typeof myStickerLibrary !== 'undefined' && Array.isArray(myStickerLibrary) ? myStickerLibrary : [];
        const partnerStickers = typeof stickerLibrary !== 'undefined' && Array.isArray(stickerLibrary) ? stickerLibrary : [];
        const builtInEmojis = Array.from(new Set([
            ...(typeof CONSTANTS !== 'undefined' && Array.isArray(CONSTANTS.REPLY_EMOJIS) ? CONSTANTS.REPLY_EMOJIS : []),
            ...normalizePairGroups(source.emoji, 'system-emojis').flatMap(group => group.cards.map(card => card.text))
        ].map(value => String(value || '').trim()).filter(Boolean)));
        const customEmojiItems = typeof customEmojis !== 'undefined' && Array.isArray(customEmojis) ? customEmojis : [];
        const emojiGroups = [
            {
                id: 'emojis-system',
                name: '系统自带 Emoji',
                cards: builtInEmojis.map((emoji, index) => ({
                    id: `emoji-system-${index}`,
                    text: emoji,
                    nativeValue: emoji,
                    emojiSource: 'system'
                }))
            },
            ...normalizeExistingGroups('emojis', customEmojiItems, [], (emoji, index) => ({
                id: `emoji-custom-${index}`,
                text: String(emoji || ''),
                nativeValue: emoji,
                emojiSource: 'custom'
            })).map(group => ({ ...group, name: '我的 Emoji' }))
        ].filter(group => group.cards.length);

        return [
            {
                id: 'custom',
                label: '我的字卡',
                get groups() {
                    const cards = libraryState.customCards.map(card => ({
                        id: String(card.id),
                        text: String(card.text || '')
                    })).filter(card => card.text.trim());
                    return cards.length ? [{ id: 'custom-group', name: '我的字卡', cards }] : [];
                }
            },
            { id: 'main', label: '默认聊天字卡', groups: normalizePairGroups(source.main, 'main') },
            { id: 'dictionary', label: '聊天词典', groups: normalizePairGroups([...(source.dict_ext || []), ...(source.dict || [])], 'dictionary') },
            { id: 'interactions', label: '互动字卡', groups: interactions },
            { id: 'checkin', label: '跨桌面查岗', groups: checkinGroups },
            { id: 'mood', label: '聊天情绪', groups: moodGroups },
            { id: 'taMood', label: 'TA 心情', groups: taMoodGroups },
            ...Object.entries(FEATURE_CATEGORIES)
                .filter(([key]) => Array.isArray(source[key]))
                .map(([key, label]) => ({ id: key, label, groups: normalizePairGroups(source[key], key) })),
            {
                id: 'myStickers',
                label: '我的表情包',
                groups: normalizeExistingGroups('myStickers', myStickers, [], (src, index) => ({
                    id: `my-sticker-${index}`,
                    text: '表情包',
                    imageSrc: String(src || ''),
                    nativeValue: src
                }))
            },
            {
                id: 'partnerStickers',
                label: '他的表情包',
                groups: normalizeExistingGroups('partnerStickers', partnerStickers, [], (src, index) => ({
                    id: `partner-sticker-${index}`,
                    text: '表情包',
                    imageSrc: String(src || ''),
                    nativeValue: src
                }))
            },
            {
                id: 'emojis',
                label: 'Emoji',
                groups: emojiGroups
            },
            {
                id: 'myPokes',
                label: '我的拍一拍',
                groups: normalizeExistingGroups('myPokes', MY_POKE_PRESETS, [], (text, index) => ({
                    id: `my-poke-${index}`,
                    text: String(text || '').trim(),
                    nativeValue: text
                }))
            },
            {
                id: 'partnerPokes',
                label: '他的拍一拍',
                groups: normalizeExistingGroups('partnerPokes', existingPokes, typeof customPokeGroups !== 'undefined' ? customPokeGroups : [], (text, index) => ({
                    id: `partner-poke-${index}`,
                    text: String(text || '').trim(),
                    nativeValue: text
                }))
            }
        ];
    };

    const getCategory = categoryId => catalog.find(category => category.id === categoryId);
    const getCategoryCards = category => category.groups.flatMap(group => group.cards.map(card => ({ card, group })));
    const isCategoryEnabled = categoryId => libraryState.categoryEnabled[categoryId] !== false;
    const isLibraryEnabled = () => libraryState.enabled !== false;
    const isGroupDisabled = (categoryId, groupId, group) =>
        !!(group && group.sourceDisabled) || !!libraryState.groupDisabled[`${categoryId}:${groupId}`];
    const isCardDisabled = cardId => !!libraryState.disabled[cardId];

    const readDisabledSet = key => {
        try {
            const raw = localStorage.getItem(key);
            return raw ? new Set(JSON.parse(raw)) : new Set();
        } catch (error) {
            console.error(`[mochi-card-library] 读取${key}失败:`, error);
            return new Set();
        }
    };

    const saveDisabledSet = (key, set) => {
        try {
            localStorage.setItem(key, JSON.stringify(Array.from(set)));
        } catch (error) {
            console.error(`[mochi-card-library] 保存${key}失败:`, error);
            if (typeof showNotification === 'function') showNotification('字卡启停状态保存失败', 'warning');
        }
    };

    const getNativeDisabledStorageKey = categoryId => ({
        myStickers: 'disabledMochiMyStickerItems',
        partnerStickers: 'disabledStickerItems',
        emojis: 'disabledMochiEmojiItems',
        myPokes: 'disabledMochiMyPokeItems',
        partnerPokes: 'disabledMochiPartnerPokeItems'
    })[categoryId];

    const isNativeCardDisabled = (categoryId, card) => {
        const key = getNativeDisabledStorageKey(categoryId);
        return !!key && readDisabledSet(key).has(card.nativeValue);
    };

    const toggleNativeCard = (categoryId, card) => {
        const key = getNativeDisabledStorageKey(categoryId);
        if (!key) return false;
        const disabled = readDisabledSet(key);
        if (disabled.has(card.nativeValue)) disabled.delete(card.nativeValue);
        else disabled.add(card.nativeValue);
        saveDisabledSet(key, disabled);
        return true;
    };

    const getEnabledCards = categoryId => {
        if (!isLibraryEnabled()) return [];
        const category = getCategory(categoryId);
        if (!category || !isCategoryEnabled(categoryId)) return [];
        return category.groups
            .filter(group => !isGroupDisabled(categoryId, group.id, group))
            .flatMap(group => group.cards)
            .filter(card => !isCardDisabled(card.id) && !isNativeCardDisabled(categoryId, card))
            .map(card => cardText(card).trim())
            .filter(Boolean);
    };

    const getEnabledNativeCards = categoryId => {
        if (!isLibraryEnabled()) return [];
        const category = getCategory(categoryId);
        if (!category || !isCategoryEnabled(categoryId)) return [];
        return category.groups
            .filter(group => !isGroupDisabled(categoryId, group.id, group))
            .flatMap(group => group.cards)
            .filter(card => !isCardDisabled(card.id) && !isNativeCardDisabled(categoryId, card));
    };

    const getEnabledNativeValues = categoryId => getEnabledNativeCards(categoryId)
        .map(card => card.nativeValue)
        .filter(value => value !== undefined && value !== null);

    const makeButton = (text, className, dataset) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.className = className || '';
        Object.keys(dataset || {}).forEach(key => { button.dataset[key] = dataset[key]; });
        return button;
    };

    const renderCategoryTabs = () => {
        const container = document.getElementById('mochi-card-categories');
        if (!container) return;
        container.replaceChildren();
        catalog.forEach(category => {
            const count = getCategoryCards(category).length;
            const button = makeButton(`${category.label} (${count})`, activeCategory === category.id ? 'active' : '', {
                category: category.id
            });
            container.appendChild(button);
        });
    };

    const ensureCustomCardTools = () => {
        const categories = document.getElementById('mochi-card-categories');
        if (!categories || document.getElementById('mochi-custom-card-tools')) return;
        const tools = document.createElement('div');
        tools.id = 'mochi-custom-card-tools';
        tools.className = 'mochi-custom-card-tools';
        tools.hidden = true;
        tools.innerHTML = `
            <button type="button" id="mochi-filter-duplicate-cards">筛选重复字卡</button>
            <button type="button" id="mochi-delete-duplicate-cards">删除重复字卡</button>
        `;
        categories.after(tools);
        tools.querySelector('#mochi-filter-duplicate-cards').addEventListener('click', () => {
            showOnlyDuplicateCustomCards = !showOnlyDuplicateCustomCards;
            visibleCount = PAGE_SIZE;
            renderAll();
        });
        tools.querySelector('#mochi-delete-duplicate-cards').addEventListener('click', () => {
            const removedCount = removeDuplicateCustomCards();
            showOnlyDuplicateCustomCards = false;
            if (removedCount) {
                saveState();
            }
            visibleCount = PAGE_SIZE;
            renderAll();
            if (typeof showNotification === 'function') {
                showNotification(removedCount
                    ? `已清理 ${removedCount} 张重复或空白字卡`
                    : '没有重复字卡', removedCount ? 'success' : 'info');
            }
        });
    };

    const renderCustomCardTools = () => {
        const tools = document.getElementById('mochi-custom-card-tools');
        if (!tools) return;
        tools.hidden = activeCategory !== 'custom';
        const filterButton = tools.querySelector('#mochi-filter-duplicate-cards');
        if (filterButton) filterButton.textContent = showOnlyDuplicateCustomCards ? '显示全部字卡' : '筛选重复字卡';
    };

    const renderLibraryMasterToggle = () => {
        const button = document.getElementById('mochi-library-master-toggle');
        if (!button) return;
        const enabled = isLibraryEnabled();
        button.textContent = enabled ? '已启用 · 点按停用' : '已停用 · 点按启用';
        button.classList.toggle('is-disabled', !enabled);
        button.setAttribute('aria-pressed', String(enabled));
    };

    const renderGroupFilter = () => {
        const select = document.getElementById('mochi-card-group-filter');
        const category = getCategory(activeCategory);
        if (!select || !category) return;
        const previous = select.value;
        select.replaceChildren(new Option('全部分组', ''));
        category.groups.forEach(group => select.add(new Option(group.name, group.id)));
        if (category.groups.some(group => group.id === previous)) select.value = previous;
    };

    const ensureStickerUploadControls = () => {
        const footer = document.querySelector('.mochi-card-list-footer');
        if (!footer || footer.querySelector('[data-mochi-upload-owner]')) return;
        ['mine', 'partner'].forEach(owner => {
            const button = makeButton(
                owner === 'mine' ? '上传我的表情包' : '上传他的表情包',
                '',
                { mochiUploadOwner: owner }
            );
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.multiple = true;
            input.hidden = true;
            input.addEventListener('change', async () => {
                const files = Array.from(input.files || []);
                input.value = '';
                if (!files.length) return;
                await uploadStickerImages(owner, files);
            });
            button.addEventListener('click', () => input.click());
            footer.append(button, input);
        });
    };

    const renderStickerUploadControls = () => {
        ensureStickerUploadControls();
        document.querySelectorAll('[data-mochi-upload-owner]').forEach(button => {
            const category = button.dataset.mochiUploadOwner === 'mine' ? 'myStickers' : 'partnerStickers';
            button.hidden = activeCategory !== category;
        });
    };

    const readStickerFile = file => new Promise((resolve, reject) => {
        if (typeof window.optimizeImage === 'function') {
            window.optimizeImage(file, 300, 0.8).then(resolve, reject);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
        reader.readAsDataURL(file);
    });

    const uploadStickerImages = async (owner, files) => {
        const oversized = files.filter(file => file.size > 2 * 1024 * 1024);
        if (oversized.length && typeof showNotification === 'function') {
            showNotification(`${oversized.length} 张图片超过 2MB，已跳过`, 'warning');
        }
        const validFiles = files.filter(file => file.type.startsWith('image/') && file.size <= 2 * 1024 * 1024);
        if (!validFiles.length) {
            if (typeof showNotification === 'function') showNotification('没有可上传的图片（仅支持 2MB 以内的图片）', 'warning');
            return;
        }

        const uploaded = [];
        let failures = 0;
        for (const file of validFiles) {
            try {
                uploaded.push(await readStickerFile(file));
            } catch (error) {
                failures++;
                console.error('[mochi-card-library] 图片处理失败:', error);
            }
        }
        if (!uploaded.length) {
            if (typeof showNotification === 'function') showNotification('图片处理失败，请换图后重试', 'warning');
            return;
        }

        const isMine = owner === 'mine';
        const key = isMine ? 'myStickerLibrary' : 'stickerLibrary';
        const current = isMine ? myStickerLibrary : stickerLibrary;
        const updated = [...(Array.isArray(current) ? current : []), ...uploaded];
        try {
            await localforage.setItem(getStorageKey(key), updated);
            if (isMine) myStickerLibrary = updated;
            else stickerLibrary = updated;
            catalog = buildCatalog();
            renderAll();
            if (typeof showNotification === 'function') {
                showNotification(
                    failures ? `上传完成：${uploaded.length} 张成功，${failures} 张失败` : `已添加 ${uploaded.length} 张表情包`,
                    failures ? 'warning' : 'success'
                );
            }
        } catch (error) {
            console.error('[mochi-card-library] 保存表情包失败:', error);
            if (typeof showNotification === 'function') showNotification('保存失败，请检查本地存储空间', 'warning');
        }
    };

    const renderCards = () => {
        const container = document.getElementById('mochi-card-list');
        const count = document.getElementById('mochi-card-count');
        const moreButton = document.getElementById('mochi-card-more');
        const category = getCategory(activeCategory);
        if (!container || !count || !moreButton || !category) return;
        container.replaceChildren();

        const groupFilter = document.getElementById('mochi-card-group-filter').value;
        const search = document.getElementById('mochi-card-search').value.trim().toLocaleLowerCase();
        const duplicateIds = activeCategory === 'custom' && showOnlyDuplicateCustomCards
            ? getDuplicateCustomCardIds()
            : null;
        const filtered = getCategoryCards(category).filter(({ card, group }) => {
            if (duplicateIds && !duplicateIds.has(String(card.id))) return false;
            if (groupFilter && group.id !== groupFilter) return false;
            return !search || `${group.name}\n${cardText(card)}`.toLocaleLowerCase().includes(search);
        });
        count.textContent = `${filtered.length} 张`;

        const enabled = isCategoryEnabled(category.id);
        container.appendChild(makeButton(
            enabled ? '停用此分类' : '启用此分类',
            `mochi-category-toggle${enabled ? '' : ' is-disabled'}`,
            { action: 'toggle-category', category: category.id }
        ));

        const page = filtered.slice(0, visibleCount);
        const seenGroups = new Set();
        page.forEach(({ card, group }) => {
            if (!seenGroups.has(group.id)) {
                seenGroups.add(group.id);
                const heading = document.createElement('div');
                heading.className = 'mochi-card-group-heading';
                const title = document.createElement('strong');
                title.textContent = group.name;
                const groupDisabled = isGroupDisabled(category.id, group.id, group);
                const toggle = makeButton(groupDisabled ? '启用分组' : '停用分组', 'mochi-card-small-button', {
                    action: 'toggle-group',
                    category: category.id,
                    group: group.id
                });
                heading.append(title, toggle);
                container.appendChild(heading);
            }

            const disabled = isCardDisabled(card.id) || isNativeCardDisabled(category.id, card);
            const row = document.createElement('article');
            row.className = `mochi-card-row${disabled || !enabled || isGroupDisabled(category.id, group.id, group) ? ' is-disabled' : ''}`;
            if (card.imageSrc) {
                const image = document.createElement('img');
                image.src = card.imageSrc;
                image.alt = '表情包';
                image.loading = 'lazy';
                image.style.cssText = 'width:64px;height:64px;object-fit:cover;border-radius:10px;flex-shrink:0;';
                row.appendChild(image);
            }
            const text = document.createElement('p');
            text.textContent = cardText(card);
            if (category.id === 'emojis') text.style.fontSize = '24px';
            const actions = document.createElement('div');
            actions.className = 'mochi-card-row-actions';
            actions.appendChild(makeButton(disabled ? '启用' : '停用', 'mochi-card-small-button', {
                action: 'toggle-card',
                category: category.id,
                card: card.id
            }));
            if (!card.imageSrc && category.id !== 'emojis') {
                actions.appendChild(makeButton('编辑', 'mochi-card-small-button', {
                    action: 'edit-card',
                    category: category.id,
                    card: card.id
                }));
            }
            row.append(text, actions);
            container.appendChild(row);
        });

        moreButton.hidden = filtered.length <= visibleCount;
        moreButton.textContent = `显示更多（剩余 ${Math.max(filtered.length - visibleCount, 0)} 张）`;
        if (!filtered.length) {
            const empty = document.createElement('p');
            empty.className = 'mochi-card-empty';
            empty.textContent = showOnlyDuplicateCustomCards ? '没有重复字卡。' : '没有找到字卡。';
            container.appendChild(empty);
        }
    };

    const renderSettingCategories = () => {
        const container = document.getElementById('mochi-reply-setting-categories');
        if (!container) return;
        container.replaceChildren();
        SETTING_CATEGORIES.forEach(category => {
            container.appendChild(makeButton(category.label, activeSettingCategory === category.id ? 'active' : '', {
                settingCategory: category.id
            }));
        });
    };

    const appendSettingRow = (container, label, description, input, key) => {
        const row = document.createElement('label');
        row.className = 'mochi-setting-row';
        const copy = document.createElement('span');
        copy.className = 'mochi-setting-copy';
        const title = document.createElement('strong');
        title.textContent = label;
        const help = document.createElement('small');
        help.textContent = description;
        copy.append(title, help);
        input.dataset.settingKey = key;
        row.append(copy, input);
        container.appendChild(row);
    };

    const makeNumberInput = (value, min, max, step) => {
        const input = document.createElement('input');
        input.type = 'number';
        input.value = String(value);
        input.min = String(min);
        input.max = String(max);
        input.step = String(step || 1);
        return input;
    };

    const makeCheckbox = checked => {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!checked;
        return input;
    };

    const renderSettings = () => {
        const container = document.getElementById('mochi-reply-settings-content');
        if (!container) return;
        container.replaceChildren();
        const title = document.createElement('h3');
        const description = document.createElement('p');
        container.append(title, description);

        if (activeSettingCategory === 'chat') {
            title.textContent = '聊天回复';
            description.textContent = '这些设置会影响对方的自动回复与字卡抽取。';
            const minDelayInput = makeNumberInput(settings.replyDelayMin / 1000, 1, 360);
            minDelayInput.className = 'mochi-reply-delay-input';
            minDelayInput.inputMode = 'numeric';
            appendSettingRow(container, '最短回复间隔（秒）', '本轮自动回复开始前等待的最短时间。', minDelayInput, 'replyDelayMin');
            const maxDelayInput = makeNumberInput(settings.replyDelayMax / 1000, 1, 1560);
            maxDelayInput.className = 'mochi-reply-delay-input';
            maxDelayInput.inputMode = 'numeric';
            appendSettingRow(container, '最长回复间隔（秒）', '本轮回复（包括多条字卡）完成前等待的最长时间。', maxDelayInput, 'replyDelayMax');
            appendSettingRow(container, '最少连续回复数', '每次触发时至少发送几条。', makeNumberInput(settings.replyCountMin, 1, 10), 'replyCountMin');
            appendSettingRow(container, '最多连续回复数', '每次触发时最多发送几条。', makeNumberInput(settings.replyCountMax, 1, 10), 'replyCountMax');
            appendSettingRow(container, '启用自动回复', '关闭后对方不会自动回复聊天消息。', makeCheckbox(settings.replyEnabled), 'replyEnabled');
            appendSettingRow(container, '我的字卡使用占比（%）', '控制从字卡库“我的字卡”抽取的比例；其余从当前启用的系统字卡中抽取。', makeNumberInput(replySettings.defaultCardProbability, 0, 100), 'defaultCardProbability');
            appendSettingRow(container, '启用系统预设字卡', '关闭后自动回复只从字卡库“我的字卡”抽取。', makeCheckbox(replySettings.systemCardsEnabled !== false), 'systemCardsEnabled');
            appendSettingRow(container, '启用词典拼字造句', '开启后，部分自动回复会从聊天词典组合短句。', makeCheckbox(replySettings.dictionarySpellingEnabled), 'dictionarySpellingEnabled');
            appendSettingRow(container, '拼字造句概率（%）', '每条回复触发词典拼字的概率。', makeNumberInput(replySettings.dictionarySpellingProbability, 0, 100), 'dictionarySpellingProbability');
            appendSettingRow(container, '拼字最少词数', '每句至少组合的词条数量。', makeNumberInput(replySettings.dictionaryWordMin, 1, 10), 'dictionaryWordMin');
            appendSettingRow(container, '拼字最多词数', '每句最多组合的词条数量。', makeNumberInput(replySettings.dictionaryWordMax, 1, 10), 'dictionaryWordMax');
            appendSettingRow(container, '贴图回复概率（%）', '有可用贴图时，追加贴图回复的概率。', makeNumberInput(replySettings.stickerReplyProbability, 0, 100), 'stickerReplyProbability');
            appendSettingRow(container, '表情回复概率（%）', '有可用自定义表情时，加入表情的概率。', makeNumberInput(replySettings.emojiReplyProbability, 0, 100), 'emojiReplyProbability');
        } else if (activeSettingCategory === 'mailbox') {
            title.textContent = '信箱回复';
            description.textContent = '调整对方收到来信后的预计回复时间。';
            const interval = Number(localStorage.getItem('envelopeReplyIntervalHours')) || replySettings.mailboxReplyIntervalHours;
            appendSettingRow(container, '回信间隔（小时）', '新寄出的信件会按此间隔生成回信。', makeNumberInput(interval, 1, 168), 'mailboxReplyIntervalHours');
        } else if (activeSettingCategory === 'moments') {
            title.textContent = '朋友圈互动';
            description.textContent = '调整对方自动发布新动态的间隔。';
            const interval = typeof window.getHomeMomentsIntervalHours === 'function'
                ? window.getHomeMomentsIntervalHours()
                : replySettings.momentsIntervalHours;
            appendSettingRow(container, '自动发动态间隔（小时）', '间隔到期后，对方会从已启用的回复字卡中发布一条动态。', makeNumberInput(interval, 1, 168), 'momentsIntervalHours');
        } else if (activeSettingCategory === 'other') {
            title.textContent = '其他回复行为';
            description.textContent = '调整已读状态、输入提示与自动回复的附加表现。';
            appendSettingRow(container, '启用正在输入提示', '对方回复前显示输入状态。', makeCheckbox(settings.typingIndicatorEnabled), 'typingIndicatorEnabled');
            appendSettingRow(container, '允许已读不回', '开启后，对方可能只读消息而不回复。', makeCheckbox(settings.allowReadNoReply), 'allowReadNoReply');
            appendSettingRow(container, '已读不回概率（%）', '仅在开启已读不回时生效。', makeNumberInput(Math.round((Number(settings.readNoReplyChance) || 0) * 100), 0, 100), 'readNoReplyChance');
        } else {
            const category = SETTING_CATEGORIES.find(item => item.id === activeSettingCategory);
            title.textContent = `${category ? category.label : '回复设置'}`;
            description.textContent = activeSettingCategory === 'mailbox'
                ? '信箱回复时间沿用当前信箱的间隔设置。'
                : activeSettingCategory === 'moments'
                    ? '朋友圈的自动动态间隔可在朋友圈页面中调整。'
                    : '当前网站尚未实现此类自动回复触发器；相关系统字卡仍可在字卡库中浏览、搜索和启停。';
            const note = document.createElement('p');
            note.className = 'mochi-setting-note';
            note.textContent = activeSettingCategory === 'group'
                ? '群聊目前支持手动发送消息，没有自动群聊回复逻辑。'
                : activeSettingCategory === 'checkin'
                    ? '查岗题库启用后，聊天中出现「你在干嘛」「查岗」等内容时会抽取问答回复；不需要单独界面。'
                    : activeSettingCategory === 'mailbox'
                        ? '可在信箱中使用「回复间隔」控件调整回信时间。'
                        : activeSettingCategory === 'moments'
                            ? '可在朋友圈顶部选择对方自动发动态的时间间隔。'
                            : '现有自动回复可调节项已放在「聊天」分类。';
            container.appendChild(note);
        }
    };

    const renderAll = () => {
        renderLibraryMasterToggle();
        renderCategoryTabs();
        renderCustomCardTools();
        renderGroupFilter();
        renderCards();
        renderStickerUploadControls();
        renderSettingCategories();
        renderSettings();
    };

    const setSettingValue = (key, value) => {
        if (key === 'replyDelayMin' || key === 'replyDelayMax') {
            const seconds = Number.parseInt(String(value), 10);
            const maxSeconds = key === 'replyDelayMin' ? 360 : 1560;
            settings[key] = Math.max(1000, Math.min(maxSeconds * 1000, (Number.isFinite(seconds) ? seconds : 1) * 1000));
            if (settings.replyDelayMin > settings.replyDelayMax) {
                if (key === 'replyDelayMin') settings.replyDelayMax = settings.replyDelayMin;
                else settings.replyDelayMin = settings.replyDelayMax;
            }
        } else if (key === 'replyCountMin' || key === 'replyCountMax') {
            settings[key] = Math.max(1, Math.min(10, Math.floor(Number(value) || 1)));
            if (settings.replyCountMin > settings.replyCountMax) {
                if (key === 'replyCountMin') settings.replyCountMax = settings.replyCountMin;
                else settings.replyCountMin = settings.replyCountMax;
            }
        } else if (key === 'mailboxReplyIntervalHours') {
            replySettings[key] = Math.max(1, Math.min(168, Math.floor(Number(value) || 1)));
            try {
                localStorage.setItem('envelopeReplyIntervalHours', String(replySettings[key]));
            } catch (error) {
                console.error('[mochi-card-library] 保存信箱回复间隔失败:', error);
                if (typeof showNotification === 'function') showNotification('信箱回复间隔保存失败', 'warning');
            }
        } else if (key === 'momentsIntervalHours') {
            replySettings[key] = Math.max(1, Math.min(168, Math.floor(Number(value) || 1)));
            if (typeof window.setHomeMomentsIntervalHours === 'function') {
                window.setHomeMomentsIntervalHours(replySettings[key]).catch(error => {
                    console.error('[mochi-card-library] 保存朋友圈间隔失败:', error);
                    if (typeof showNotification === 'function') showNotification('朋友圈间隔保存失败', 'warning');
                });
            }
        } else if (key === 'readNoReplyChance') {
            settings[key] = Math.max(0, Math.min(1, (Number(value) || 0) / 100));
        } else if (key in settings) {
            const input = document.querySelector(`[data-setting-key="${key}"]`);
            settings[key] = input && input.type === 'checkbox' ? input.checked : value;
        } else if (key in replySettings) {
            const input = document.querySelector(`[data-setting-key="${key}"]`);
            replySettings[key] = input && input.type === 'checkbox'
                ? input.checked
                : Math.max(0, Math.min(100, Number(value) || 0));
            if (key === 'dictionaryWordMin' || key === 'dictionaryWordMax') {
                replySettings[key] = Math.max(1, Math.min(10, Math.floor(Number(value) || 1)));
                if (replySettings.dictionaryWordMin > replySettings.dictionaryWordMax) {
                    if (key === 'dictionaryWordMin') replySettings.dictionaryWordMax = replySettings.dictionaryWordMin;
                    else replySettings.dictionaryWordMin = replySettings.dictionaryWordMax;
                }
            }
        }
        saveState();
        if (key === 'replyDelayMin' || key === 'replyDelayMax') {
            ['replyDelayMin', 'replyDelayMax'].forEach(delayKey => {
                const delayInput = document.querySelector(`[data-setting-key="${delayKey}"]`);
                if (delayInput) delayInput.value = String(settings[delayKey] / 1000);
            });
        } else {
            renderSettings();
        }
    };

    const openEditor = (cardId, isCustom) => {
        const editor = document.getElementById('mochi-card-editor');
        const textarea = document.getElementById('mochi-card-editor-text');
        const title = document.getElementById('mochi-card-editor-title');
        if (!editor || !textarea || !title) return;
        editingCardId = cardId;
        editingCustomCard = !!isCustom;
        if (isCustom && cardId) {
            const card = libraryState.customCards.find(item => item.id === cardId);
            textarea.value = card ? card.text : '';
        } else if (cardId) {
            const category = getCategory(activeCategory);
            const found = category && getCategoryCards(category).find(item => item.card.id === cardId);
            textarea.value = found ? cardText(found.card) : '';
        } else {
            textarea.value = '';
        }
        title.textContent = cardId ? '编辑字卡' : '新增自定义字卡';
        document.getElementById('mochi-card-library-view').hidden = true;
        document.getElementById('mochi-reply-settings-view').hidden = true;
        editor.hidden = false;
        textarea.focus();
    };

    const closeEditor = () => {
        document.getElementById('mochi-card-editor').hidden = true;
        document.getElementById('mochi-card-library-view').hidden = false;
        editingCardId = null;
        editingCustomCard = false;
    };

    const saveEditor = () => {
        const textarea = document.getElementById('mochi-card-editor-text');
        const text = textarea.value.trim();
        if (!text) {
            if (typeof showNotification === 'function') showNotification('字卡内容不能为空', 'warning');
            return;
        }
        if (!editingCardId) {
            libraryState.customCards.push({
                id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                text
            });
            activeCategory = 'custom';
        } else if (editingCustomCard) {
            const card = libraryState.customCards.find(item => item.id === editingCardId);
            if (card) card.text = text;
        } else {
            libraryState.edits[editingCardId] = text;
        }
        saveState();
        closeEditor();
        renderAll();
    };

    const handleCardListClick = event => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        const { action, category, group, card } = button.dataset;
        if (action === 'toggle-category') {
            libraryState.categoryEnabled[category] = !isCategoryEnabled(category);
        } else if (action === 'toggle-group') {
            const key = `${category}:${group}`;
            const currentCategory = getCategory(category);
            const currentGroup = currentCategory && currentCategory.groups.find(item => item.id === group);
            if (currentGroup && currentGroup.sourceGroup) {
                currentGroup.sourceGroup.disabled = !currentGroup.sourceGroup.disabled;
                currentGroup.sourceDisabled = !!currentGroup.sourceGroup.disabled;
            } else {
                libraryState.groupDisabled[key] = !libraryState.groupDisabled[key];
            }
        } else if (action === 'toggle-card') {
            const currentCategory = getCategory(category);
            const currentCard = currentCategory && getCategoryCards(currentCategory).find(item => item.card.id === card);
            if (currentCard && getNativeDisabledStorageKey(category)) {
                toggleNativeCard(category, currentCard.card);
            } else {
                libraryState.disabled[card] = !libraryState.disabled[card];
            }
        } else if (action === 'edit-card') {
            editingCustomCard = category === 'custom';
            openEditor(card, editingCustomCard);
            return;
        }
        saveState();
        renderAll();
    };

    const handleSettingsInput = event => {
        const input = event.target.closest('[data-setting-key]');
        if (!input) return;
        setSettingValue(input.dataset.settingKey, input.type === 'checkbox' ? input.checked : input.value);
    };

    const exportCustomCards = () => {
        const blob = new Blob([JSON.stringify(libraryState.customCards, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'my-mochi-cards.json';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const ensureTopActions = modal => {
        if (modal.querySelector('.mochi-card-top-actions')) return;
        const actions = document.createElement('div');
        actions.className = 'mochi-card-top-actions';
        actions.innerHTML = `
            <button type="button" id="mochi-backup-all">备份全部数据</button>
            <button type="button" id="mochi-restore-all">导入恢复数据</button>
            <input type="file" id="mochi-restore-file" accept=".json,.zip,application/json,application/zip" hidden>
            <label class="mochi-card-keepalive">
                <span><strong>后台尽力保活</strong><small>辅助后台计时；浏览器或系统仍可能暂停页面</small></span>
                <input type="checkbox" id="mochi-background-keepalive">
            </label>
        `;
        const tabs = modal.querySelector('.mochi-card-app-tabs');
        if (tabs) tabs.before(actions);

        const backupButton = actions.querySelector('#mochi-backup-all');
        backupButton.addEventListener('click', () => {
            if (typeof window.exportAllData === 'function') {
                window.exportAllData();
            } else if (typeof showNotification === 'function') {
                showNotification('全量备份模块未加载，请刷新页面重试', 'error');
            }
        });

        const restoreButton = actions.querySelector('#mochi-restore-all');
        const restoreInput = actions.querySelector('#mochi-restore-file');
        restoreButton.addEventListener('click', () => restoreInput.click());
        restoreInput.addEventListener('change', async () => {
            const file = restoreInput.files && restoreInput.files[0];
            restoreInput.value = '';
            if (!file) return;
            if (typeof window.importAllData !== 'function') {
                if (typeof showNotification === 'function') showNotification('全量恢复模块未加载，请刷新页面重试', 'error');
                return;
            }
            try {
                await window.importAllData(file);
            } catch (error) {
                console.error('[mochi-card-library] 全量恢复失败:', error);
                if (typeof showNotification === 'function') showNotification('导入恢复失败，请重试', 'error');
            }
        });

        const keepAliveToggle = actions.querySelector('#mochi-background-keepalive');
        keepAliveToggle.checked = localStorage.getItem('backgroundKeepAlive') === '1';
        keepAliveToggle.addEventListener('change', () => {
            if (typeof window.setBackgroundKeepAlive !== 'function'
                || !window.setBackgroundKeepAlive(keepAliveToggle.checked)) {
                keepAliveToggle.checked = false;
                if (typeof showNotification === 'function') {
                    showNotification('当前浏览器无法启动后台计时辅助', 'warning');
                }
            }
        });
    };

    const ensureInitialized = () => {
        if (!libraryState) libraryState = getLibraryState();
        if (!replySettings) replySettings = getReplySettings();
        if (!catalog) catalog = buildCatalog();
        if (!libraryState.legacyReplyCardsImported) {
            mergeLegacyReplyCards();
            libraryState.legacyReplyCardsImported = true;
            saveState();
        }
    };

    const getMochiSystemReplyPool = messageText => {
        ensureInitialized();
        if (replySettings.systemCardsEnabled === false) return [];

        const text = String(messageText || '');
        const contextualPool = [];
        Object.entries(FEATURE_TRIGGERS).forEach(([categoryId, trigger]) => {
            if (trigger.test(text)) contextualPool.push(...getEnabledCards(categoryId));
        });
        if (contextualPool.length) return contextualPool;

        const pool = [];
        ['main', 'interactions', 'mood', 'taMood', 'drift'].forEach(categoryId => {
            pool.push(...getEnabledCards(categoryId));
        });
        return pool;
    };

    const getMochiCustomReplyPool = () => {
        ensureInitialized();
        return getEnabledCards('custom');
    };

    const getMochiDictionaryWords = () => {
        ensureInitialized();
        return replySettings.systemCardsEnabled === false ? [] : getEnabledCards('dictionary');
    };

    const getMochiCheckinReply = messageText => {
        ensureInitialized();
        if (!isLibraryEnabled() || replySettings.systemCardsEnabled === false
            || !isCategoryEnabled('checkin')
            || !/你在干嘛|在做什么|在忙吗|查岗|你在哪|到家了吗/.test(String(messageText || ''))) return '';
        const enabledQuestions = (window.MOCHI_CHECKIN_CARDS || []).filter((question, index) => {
            const categoryKey = String(question.cat || 'checkin');
            const groupId = `checkin-${categoryKey}`;
            const cardId = `checkin-${question.id || index}`;
            return !isGroupDisabled('checkin', groupId) && !isCardDisabled(cardId);
        });
        const question = enabledQuestions[Math.floor(Math.random() * enabledQuestions.length)];
        if (!question) return '';
        const options = (question.options || []).filter(option => Array.isArray(option.reply) && option.reply.length);
        const option = options[Math.floor(Math.random() * options.length)];
        if (!option) return '';
        const replies = option.reply.map(text => String(text || '').trim()).filter(Boolean);
        return replies[Math.floor(Math.random() * replies.length)] || '';
    };

    const formatMochiReplyCard = text => String(text || '')
        .replace(/\{d\}/g, ['米饭', '面条', '饺子', '粥', '三明治'][Math.floor(Math.random() * 5)])
        .replace(/\{n\}/g, String(getAppSettings().myName || '你'))
        .replace(/\{m\}/g, '记得喝水');

    const setMochiLibraryEnabled = enabled => {
        ensureInitialized();
        libraryState.enabled = !!enabled;
        saveState();
        renderLibraryMasterToggle();
        renderCards();
    };

    const createMochiSpellingReply = () => {
        ensureInitialized();
        const words = getMochiDictionaryWords();
        if (!words.length) return '';
        const minimum = Math.max(1, Math.min(10, Number(replySettings.dictionaryWordMin) || 1));
        const maximum = Math.max(minimum, Math.min(10, Number(replySettings.dictionaryWordMax) || minimum));
        const count = Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
        const picked = [];
        for (let index = 0; index < count; index++) {
            picked.push(words[Math.floor(Math.random() * words.length)]);
        }
        return `${picked.join('，')}。`;
    };

    window.getMochiReplySettings = getReplySettings;
    window.getMochiSystemReplyPool = getMochiSystemReplyPool;
    window.getMochiChatReplyPool = getMochiSystemReplyPool;
    window.getMochiCustomReplyPool = getMochiCustomReplyPool;
    window.getMochiDictionaryWords = getMochiDictionaryWords;
    window.getMochiCheckinReply = getMochiCheckinReply;
    window.formatMochiReplyCard = formatMochiReplyCard;
    window.getMochiEnabledEmojis = () => {
        ensureInitialized();
        return getEnabledNativeValues('emojis');
    };
    window.getMochiEnabledStickers = owner => {
        ensureInitialized();
        return getEnabledNativeValues(owner === 'mine' ? 'myStickers' : 'partnerStickers');
    };
    window.getMochiEnabledPokes = owner => {
        ensureInitialized();
        return getEnabledNativeValues(owner === 'mine' ? 'myPokes' : 'partnerPokes');
    };
    window.isMochiLibraryEnabled = () => {
        ensureInitialized();
        return isLibraryEnabled();
    };
    window.setMochiLibraryEnabled = setMochiLibraryEnabled;
    window.createMochiSpellingReply = createMochiSpellingReply;
    window.initMochiCardLibrary = () => {
        libraryState = getLibraryState();
        replySettings = getReplySettings();
        catalog = buildCatalog();
        const importedCount = libraryState.legacyReplyCardsImported ? 0 : mergeLegacyReplyCards();
        if (!libraryState.legacyReplyCardsImported) {
            libraryState.legacyReplyCardsImported = true;
            saveState();
            if (importedCount && typeof showNotification === 'function') {
                showNotification(`已将 ${importedCount} 张原主字卡导入“我的字卡”`, 'success');
            }
        }
        const modal = document.getElementById('mochi-card-library-modal');
        if (!modal) {
            renderAll();
            return;
        }
        ensureTopActions(modal);
        ensureCustomCardTools();
        if (modal.dataset.mochiBound === 'true') {
            renderAll();
            return;
        }
        modal.dataset.mochiBound = 'true';
        modal.querySelectorAll('[data-mochi-view]').forEach(button => {
            button.addEventListener('click', () => {
                const showLibrary = button.dataset.mochiView === 'library';
                document.getElementById('mochi-card-library-view').hidden = !showLibrary;
                document.getElementById('mochi-reply-settings-view').hidden = showLibrary;
                document.getElementById('mochi-card-editor').hidden = true;
                modal.querySelectorAll('[data-mochi-view]').forEach(tab => tab.classList.toggle('active', tab === button));
            });
        });
        document.getElementById('mochi-card-categories').addEventListener('click', event => {
            const button = event.target.closest('[data-category]');
            if (!button) return;
            activeCategory = button.dataset.category;
            visibleCount = PAGE_SIZE;
            renderAll();
        });
        document.getElementById('mochi-library-master-toggle').addEventListener('click', () => {
            setMochiLibraryEnabled(!isLibraryEnabled());
        });
        document.getElementById('mochi-card-group-filter').addEventListener('change', () => {
            visibleCount = PAGE_SIZE;
            renderCards();
        });
        document.getElementById('mochi-card-search').addEventListener('input', () => {
            visibleCount = PAGE_SIZE;
            renderCards();
        });
        document.getElementById('mochi-card-list').addEventListener('click', handleCardListClick);
        document.getElementById('mochi-card-more').addEventListener('click', () => {
            visibleCount += PAGE_SIZE;
            renderCards();
        });
        document.getElementById('mochi-card-add').addEventListener('click', () => openEditor(null, true));
        document.getElementById('mochi-card-export').addEventListener('click', exportCustomCards);
        document.getElementById('mochi-card-editor-cancel').addEventListener('click', closeEditor);
        document.getElementById('mochi-card-editor-save').addEventListener('click', saveEditor);
        document.getElementById('mochi-reply-setting-categories').addEventListener('click', event => {
            const button = event.target.closest('[data-setting-category]');
            if (!button) return;
            activeSettingCategory = button.dataset.settingCategory;
            renderSettingCategories();
            renderSettings();
        });
        document.getElementById('mochi-reply-settings-content').addEventListener('change', handleSettingsInput);
        renderAll();
    };
})();
