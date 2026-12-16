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

    let catalog = null;
    let activeCategory = 'main';
    let activeSettingCategory = 'chat';
    let visibleCount = PAGE_SIZE;
    let editingCardId = null;
    let editingCustomCard = false;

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
            customCards: Array.isArray(saved.customCards) ? saved.customCards : []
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

        return [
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
                id: 'custom',
                label: '我的字卡',
                get groups() {
                    const cards = libraryState.customCards.map(card => ({
                        id: String(card.id),
                        text: String(card.text || '')
                    })).filter(card => card.text.trim());
                    return cards.length ? [{ id: 'custom-group', name: '我的字卡', cards }] : [];
                }
            }
        ];
    };

    const getCategory = categoryId => catalog.find(category => category.id === categoryId);
    const getCategoryCards = category => category.groups.flatMap(group => group.cards.map(card => ({ card, group })));
    const isCategoryEnabled = categoryId => libraryState.categoryEnabled[categoryId] !== false;
    const isLibraryEnabled = () => libraryState.enabled !== false;
    const isGroupDisabled = (categoryId, groupId) => !!libraryState.groupDisabled[`${categoryId}:${groupId}`];
    const isCardDisabled = cardId => !!libraryState.disabled[cardId];

    const getEnabledCards = categoryId => {
        if (!isLibraryEnabled()) return [];
        const category = getCategory(categoryId);
        if (!category || !isCategoryEnabled(categoryId)) return [];
        return category.groups
            .filter(group => !isGroupDisabled(categoryId, group.id))
            .flatMap(group => group.cards)
            .filter(card => !isCardDisabled(card.id))
            .map(card => cardText(card).trim())
            .filter(Boolean);
    };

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

    const renderCards = () => {
        const container = document.getElementById('mochi-card-list');
        const count = document.getElementById('mochi-card-count');
        const moreButton = document.getElementById('mochi-card-more');
        const category = getCategory(activeCategory);
        if (!container || !count || !moreButton || !category) return;
        container.replaceChildren();

        const groupFilter = document.getElementById('mochi-card-group-filter').value;
        const search = document.getElementById('mochi-card-search').value.trim().toLocaleLowerCase();
        const filtered = getCategoryCards(category).filter(({ card, group }) => {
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
                const groupDisabled = isGroupDisabled(category.id, group.id);
                const toggle = makeButton(groupDisabled ? '启用分组' : '停用分组', 'mochi-card-small-button', {
                    action: 'toggle-group',
                    category: category.id,
                    group: group.id
                });
                heading.append(title, toggle);
                container.appendChild(heading);
            }

            const disabled = isCardDisabled(card.id);
            const row = document.createElement('article');
            row.className = `mochi-card-row${disabled || !enabled || isGroupDisabled(category.id, group.id) ? ' is-disabled' : ''}`;
            const text = document.createElement('p');
            text.textContent = cardText(card);
            const actions = document.createElement('div');
            actions.className = 'mochi-card-row-actions';
            actions.append(
                makeButton(disabled ? '启用' : '停用', 'mochi-card-small-button', {
                    action: 'toggle-card',
                    category: category.id,
                    card: card.id
                }),
                makeButton('编辑', 'mochi-card-small-button', {
                    action: 'edit-card',
                    category: category.id,
                    card: card.id
                })
            );
            row.append(text, actions);
            container.appendChild(row);
        });

        moreButton.hidden = filtered.length <= visibleCount;
        moreButton.textContent = `显示更多（剩余 ${Math.max(filtered.length - visibleCount, 0)} 张）`;
        if (!filtered.length) {
            const empty = document.createElement('p');
            empty.className = 'mochi-card-empty';
            empty.textContent = '没有找到字卡。';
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
            appendSettingRow(container, '最短回复间隔（秒）', '每条自动回复前等待的最短时间。', makeNumberInput(settings.replyDelayMin / 1000, 1, 120), 'replyDelayMin');
            appendSettingRow(container, '最长回复间隔（秒）', '每条自动回复前等待的最长时间。', makeNumberInput(settings.replyDelayMax / 1000, 1, 120), 'replyDelayMax');
            appendSettingRow(container, '最少连续回复数', '每次触发时至少发送几条。', makeNumberInput(settings.replyCountMin, 1, 10), 'replyCountMin');
            appendSettingRow(container, '最多连续回复数', '每次触发时最多发送几条。', makeNumberInput(settings.replyCountMax, 1, 10), 'replyCountMax');
            appendSettingRow(container, '启用自动回复', '关闭后对方不会自动回复聊天消息。', makeCheckbox(settings.replyEnabled), 'replyEnabled');
            appendSettingRow(container, '自定义字卡比例（%）', '其余比例从 Mochi 默认聊天字卡中抽取。', makeNumberInput(replySettings.defaultCardProbability, 0, 100), 'defaultCardProbability');
            appendSettingRow(container, '启用系统预设字卡', '关闭后自动回复仅从自定义字卡中抽取。', makeCheckbox(replySettings.systemCardsEnabled !== false), 'systemCardsEnabled');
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
        renderGroupFilter();
        renderCards();
        renderSettingCategories();
        renderSettings();
    };

    const setSettingValue = (key, value) => {
        if (key === 'replyDelayMin' || key === 'replyDelayMax') {
            settings[key] = Math.max(1000, Math.min(120000, Number(value) * 1000));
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
        renderSettings();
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
            libraryState.groupDisabled[key] = !libraryState.groupDisabled[key];
        } else if (action === 'toggle-card') {
            libraryState.disabled[card] = !libraryState.disabled[card];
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

    const ensureInitialized = () => {
        if (!libraryState) libraryState = getLibraryState();
        if (!replySettings) replySettings = getReplySettings();
        if (!catalog) catalog = buildCatalog();
    };

    const getMochiSystemReplyPool = messageText => {
        ensureInitialized();
        const customPool = getEnabledCards('custom');
        if (replySettings.systemCardsEnabled === false) return customPool;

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
        pool.push(...customPool);
        return pool;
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
    window.getMochiDictionaryWords = getMochiDictionaryWords;
    window.getMochiCheckinReply = getMochiCheckinReply;
    window.formatMochiReplyCard = formatMochiReplyCard;
    window.isMochiLibraryEnabled = () => {
        ensureInitialized();
        return isLibraryEnabled();
    };
    window.setMochiLibraryEnabled = setMochiLibraryEnabled;
    window.createMochiSpellingReply = createMochiSpellingReply;
    window.initMochiCardLibrary = () => {
        libraryState = getLibraryState();
        replySettings = getReplySettings();
        if (!catalog) catalog = buildCatalog();
        const modal = document.getElementById('mochi-card-library-modal');
        if (!modal || modal.dataset.mochiBound === 'true') {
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
