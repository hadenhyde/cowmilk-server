document.addEventListener("DOMContentLoaded", () => {
    
    // 1. FIREBASE INITIALIZATION
    const firebaseConfig = {
        databaseURL: "https://cowmilk-chat-default-rtdb.firebaseio.com"
    };
    firebase.initializeApp(firebaseConfig);
    const database = firebase.database();

    // Generate (or reuse) a persistent local profile signature so refreshing
    // the page doesn't spawn a brand new presence entry every time.
    function getOrCreatePersistentUid() {
        let storedUid = localStorage.getItem("cowmilk_session_uid");
        if (!storedUid) {
            storedUid = "user_" + Math.random().toString(36).substring(2, 9);
            localStorage.setItem("cowmilk_session_uid", storedUid);
        }
        return storedUid;
    }
    let mySessionUid = getOrCreatePersistentUid();

    // Marks when this tab loaded, so it only speaks TTS broadcasts that happen
    // AFTER it connected (not ones already sitting in the database from earlier).
    const sessionTtsStartTime = Date.now();
    
    let currentUser = { username: "Cowmilk", avatarUrl: "", status: "🎮 ROBLOX" };
    let currentChannel = "welcome-and-rules";
    let currentLiveListener = null;
    
    let activeReplyTargetId = null;
    let messageToForwardData = null;
    let localMuteRegistry = {};

    // Usernames (lowercase) allowed to run admin commands / open the admin panel.
    // Edit this list to whoever should have admin powers in your server.
    const ADMIN_USERNAMES = ["cowmilk"];

    // Get a free API key at https://tenor.com/gifapi to enable GIF search.
    // Without a key, the GIF picker will show an instructional message instead.
    const TENOR_API_KEY = "YOUR_TENOR_API_KEY";

    // Tracks each channel's slowmode/lock settings once loaded, and when I
    // personally last sent a message in each channel (for slowmode enforcement).
    let channelSettingsCache = {};
    let lastSentTimestampPerChannel = {};

    const EMOJI_SHORTCODES = {
        ":sob:": "😭", ":smile:": "😀", ":joy:": "😂", ":fire:": "🔥", ":eyes:": "👀", ":100:": "💯", ":milk:": "🥛"
    };

    const REACTION_EMOJI_SET = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

    // --- CHANNEL UNREAD-TRACKING STATE ---
    let channelLastMessageTimestamps = {};
    let watchedUnreadChannels = new Set();
    let watchedVoiceParticipantChannels = new Set();
    let currentPinnedListenerRef = null;
    let latestPinnedMessagesData = {};

    // --- TYPING INDICATOR STATE ---
    let typingTimeout = null;
    let latestTypingSnapshotData = null;

    // 2. DOM ELEMENT TREE SELECTORS
    const channelHeaderTitle = document.getElementById("headerChannelName");
    const chatInput = document.getElementById("messageInputField");
    const chatMessagesContainer = document.querySelector(".chat-messages");
    const categorizedChannelListContainer = document.getElementById("categorizedChannelListContainer");
    const createNewCategoryActionBtn = document.getElementById("createNewCategoryActionBtn");
    const createNewChannelActionBtn = document.getElementById("createNewChannelActionBtn");
    const createNewVoiceChannelActionBtn = document.getElementById("createNewVoiceChannelActionBtn");
    const voiceStatusBar = document.getElementById("voiceStatusBar");
    const voiceStatusChannelName = document.getElementById("voiceStatusChannelName");
    const voiceMuteBtn = document.getElementById("voiceMuteBtn");
    const voiceDeafenBtn = document.getElementById("voiceDeafenBtn");
    const voiceLeaveBtn = document.getElementById("voiceLeaveBtn");
    const remoteAudioContainer = document.getElementById("remoteAudioContainer");
    
    const appContainer = document.getElementById("appContainer");
    const menuToggleBtn = document.getElementById("menuToggleBtn");
    const menuOverlay = document.getElementById("menuOverlay");

    const identityModal = document.getElementById("identityModal");
    const confirmProfileBtn = document.getElementById("confirmProfileBtn");
    const modalUsernameInput = document.getElementById("modalUsernameInput");
    const modalPinInput = document.getElementById("modalPinInput");
    const modalAvatarInput = document.getElementById("modalAvatarInput");
    const modalStatusInput = document.getElementById("modalStatusInput");
    const membersContainerList = document.getElementById("membersContainerList");

    const forwardModal = document.getElementById("forwardModal");
    const forwardChannelListContainer = document.getElementById("forwardChannelListContainer");
    const closeForwardModalBtn = document.getElementById("closeForwardModalBtn");

    const replyPreviewBar = document.getElementById("replyPreviewBar");
    const replyTargetUsername = document.getElementById("replyTargetUsername");
    const replyTargetSnippet = document.getElementById("replyTargetSnippet");
    const cancelReplyBtn = document.getElementById("cancelReplyBtn");

    const imageAttachmentFileInput = document.getElementById("imageAttachmentFileInput");
    const dragDropOverlay = document.getElementById("dragDropOverlay");
    const emojiMenuBtn = document.getElementById("emojiMenuBtn");
    const emojiPickerTray = document.getElementById("emojiPickerTray");
    const gifMenuBtn = document.getElementById("gifMenuBtn");
    const gifPickerTray = document.getElementById("gifPickerTray");
    const gifSearchInput = document.getElementById("gifSearchInput");
    const gifResultsGrid = document.getElementById("gifResultsGrid");

    const imageLightboxOverlay = document.getElementById("imageLightboxOverlay");
    const lightboxImage = document.getElementById("lightboxImage");
    const lightboxUploader = document.getElementById("lightboxUploader");
    const lightboxTime = document.getElementById("lightboxTime");
    const lightboxOpenOriginal = document.getElementById("lightboxOpenOriginal");
    const lightboxCloseBtn = document.getElementById("lightboxCloseBtn");

    const adminClearUserInput = document.getElementById("adminClearUserInput");
    const adminClearUserBtn = document.getElementById("adminClearUserBtn");
    const adminSlowmodeSeconds = document.getElementById("adminSlowmodeSeconds");
    const adminSlowmodeBtn = document.getElementById("adminSlowmodeBtn");
    const adminLockToggleBtn = document.getElementById("adminLockToggleBtn");

    const messageSearchInput = document.getElementById("messageSearchInput");
    const typingIndicatorBar = document.getElementById("typingIndicatorBar");
    const ttsMuteToggleBtn = document.getElementById("ttsMuteToggleBtn");
    const pinnedMessagesBtn = document.getElementById("pinnedMessagesBtn");
    const pinnedCountBadge = document.getElementById("pinnedCountBadge");
    const pinnedMessagesPanel = document.getElementById("pinnedMessagesPanel");
    const pinnedPanelList = document.getElementById("pinnedPanelList");
    const closePinnedPanelBtn = document.getElementById("closePinnedPanelBtn");

    const openAdminPanelBtn = document.getElementById("openAdminPanelBtn");
    const adminPanelModal = document.getElementById("adminPanelModal");
    const adminPurgeAmount = document.getElementById("adminPurgeAmount");
    const adminPurgeBtn = document.getElementById("adminPurgeBtn");
    const adminMutedList = document.getElementById("adminMutedList");
    const adminChannelDeleteList = document.getElementById("adminChannelDeleteList");
    const closeAdminPanelBtn = document.getElementById("closeAdminPanelBtn");

    // Remember the last username used on this browser so the modal is prefilled.
    const rememberedUsername = localStorage.getItem("cowmilk_last_username");
    if (rememberedUsername && modalUsernameInput) modalUsernameInput.value = rememberedUsername;

    // --- PIN HASHING (lightweight username-claim system, not real auth) ---
    async function hashPin(pin) {
        const rawString = pin + "::cowmilk_salt";
        if (window.crypto && window.crypto.subtle) {
            try {
                const enc = new TextEncoder();
                const data = enc.encode(rawString);
                const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
                return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
            } catch (e) {
                // fall through to the simple fallback below
            }
        }
        // Fallback for environments without Web Crypto - not cryptographically
        // secure, but still avoids storing the raw PIN in the database.
        let hash = 0;
        for (let i = 0; i < rawString.length; i++) {
            hash = ((hash << 5) - hash + rawString.charCodeAt(i)) | 0;
        }
        return "fallback_" + Math.abs(hash).toString(16);
    }

    // --- CONNECTION STATUS MONITORING ---
    const connectedRef = database.ref(".info/connected");
    const connectionStatusEl = document.querySelector('.connection-status');
    
    connectedRef.on("value", (snap) => {
        if (snap.val() === true) {
            console.log("Connected to Firebase");
            if (connectionStatusEl) connectionStatusEl.classList.remove('offline');
        } else {
            console.warn("Disconnected from Firebase");
            if (connectionStatusEl) connectionStatusEl.classList.add('offline');
        }
    });

    // --- 3. THE PRESENCE HEARTBEAT SYSTEM ---
    function initializeUserPresence() {
        const myPresenceRef = database.ref(`presence/${mySessionUid}`);

        connectedRef.on("value", (snap) => {
            if (snap.val() === true) {
                myPresenceRef.onDisconnect().update({
                    state: "offline"
                });

                // Sweep out any stale/duplicate presence nodes that share this
                // username (leftovers from testing before persistent UIDs,
                // or from browsers where localStorage got cleared).
                database.ref("presence").once("value", (snapshot) => {
                    const staleUpdates = {};
                    snapshot.forEach(child => {
                        if (child.key === mySessionUid) return;
                        const entry = child.val();
                        if (entry && entry.username &&
                            entry.username.toLowerCase() === currentUser.username.toLowerCase()) {
                            staleUpdates[child.key] = null;
                        }
                    });
                    if (Object.keys(staleUpdates).length > 0) {
                        database.ref("presence").update(staleUpdates);
                    }

                    myPresenceRef.set({
                        username: currentUser.username,
                        avatarUrl: currentUser.avatarUrl,
                        status: currentUser.status,
                        state: "online"
                    });
                });
            }
        });
    }

    // Monitor users online status directory
    database.ref("presence").on("value", (snapshot) => {
        syncGlobalPresenceDirectory(snapshot.val());
    });

    database.ref("mutedUsers").on("value", (snapshot) => {
        localMuteRegistry = snapshot.val() || {};
    });

    database.ref("serverMetadata/channelSettings").on("value", (snapshot) => {
        channelSettingsCache = snapshot.val() || {};
        updateChatInputLockPlaceholder();
        // Update admin panel lock button if open
        if (adminPanelModal && adminPanelModal.style.display === "flex") {
            renderAdminPanel();
        }
    });

    function syncGlobalPresenceDirectory(presenceData) {
        if (!membersContainerList) return;
        membersContainerList.innerHTML = "";
        
        let onlineUsers = [];
        let offlineUsers = [
            { username: "🤖 Clyde-AI", avatarUrl: "", status: "⚙️ Core Matrix", state: "offline" }
        ];

        if (presenceData) {
            Object.keys(presenceData).forEach(uid => {
                const user = presenceData[uid];
                if (user.state === "online") {
                    onlineUsers.push(user);
                } else {
                    offlineUsers.push(user);
                }
            });
        }

        if (onlineUsers.length > 0) {
            const onlineTitle = document.createElement("div");
            onlineTitle.classList.add("member-group-title");
            onlineTitle.textContent = `ONLINE — ${onlineUsers.length}`;
            membersContainerList.appendChild(onlineTitle);

            onlineUsers.forEach(user => {
                membersContainerList.appendChild(createMemberCardNode(user, true));
            });
        }

        if (offlineUsers.length > 0) {
            const offlineTitle = document.createElement("div");
            offlineTitle.classList.add("member-group-title");
            offlineTitle.textContent = `OFFLINE — ${offlineUsers.length}`;
            membersContainerList.appendChild(offlineTitle);

            offlineUsers.forEach(user => {
                membersContainerList.appendChild(createMemberCardNode(user, false));
            });
        }
    }

    function createMemberCardNode(user, isOnline) {
        const card = document.createElement("div");
        card.classList.add("member-card");
        
        if (!isOnline) card.style.opacity = "0.45";

        const statusClass = isOnline ? "status-online" : "status-offline";
        const isUserMuted = localMuteRegistry[user.username.toLowerCase()] ? " (MUTED)" : "";
        
        let avatarHTML = (user.avatarUrl && user.avatarUrl !== "")
            ? `<img class="member-avatar-img" src="${escapeHTML(user.avatarUrl)}">`
            : `<div class="member-avatar-fallback" style="background-color: #5865f2;">${user.username.charAt(0).toUpperCase()}</div>`;

        card.innerHTML = `
            <div class="member-card-avatar-box">
                ${avatarHTML}
                <div class="status-bubble ${statusClass}"></div>
            </div>
            <div>
                <div class="member-name">${escapeHTML(user.username)}${isUserMuted}</div>
                <div class="member-game">${escapeHTML(user.status)}</div>
            </div>
        `;
        return card;
    }

    // --- 4. CHANNEL MANAGEMENT ENGINE (categories + text channels) ---
    let categoriesCache = {};
    let textChannelsCache = {};
    let textChannelCategoryCache = {};
    let voiceChannelsCache = {};
    let voiceChannelCategoryCache = {};

    function initializeCategorizedChannelSidebar() {
        const categoriesRef = database.ref("serverMetadata/categories");
        const channelsRef = database.ref("serverMetadata/channels");
        const channelCatRef = database.ref("serverMetadata/channelCategoryAssignment");
        const voiceRef = database.ref("serverMetadata/voiceChannels");
        const voiceCatRef = database.ref("serverMetadata/voiceChannelCategoryAssignment");

        channelsRef.once("value", (snapshot) => {
            if (!snapshot.exists()) {
                channelsRef.set({
                    "welcome-and-rules": true,
                    "announcements": true,
                    "resources": true,
                    "general-chat": true,
                    "ai-bot-test": true
                });
            }
        });
        voiceRef.once("value", (snapshot) => {
            if (!snapshot.exists()) voiceRef.set({ "General": true, "Gaming": true });
        });
        categoriesRef.once("value", (snapshot) => {
            if (!snapshot.exists()) {
                categoriesRef.set({
                    "Text Channels": { order: 0 },
                    "Voice Channels": { order: 1 }
                });
            }
        });

        categoriesRef.on("value", (snap) => { categoriesCache = snap.val() || {}; renderCategorizedSidebar(); });
        channelsRef.on("value", (snap) => { textChannelsCache = snap.val() || {}; renderCategorizedSidebar(); });
        channelCatRef.on("value", (snap) => { textChannelCategoryCache = snap.val() || {}; renderCategorizedSidebar(); });
        voiceRef.on("value", (snap) => { voiceChannelsCache = snap.val() || {}; renderCategorizedSidebar(); });
        voiceCatRef.on("value", (snap) => { voiceChannelCategoryCache = snap.val() || {}; renderCategorizedSidebar(); });
    }

    function renderCategorizedSidebar() {
        if (!categorizedChannelListContainer) return;
        categorizedChannelListContainer.innerHTML = "";

        const groups = {};
        function ensureGroup(name) {
            if (!groups[name]) groups[name] = { text: [], voice: [] };
            return groups[name];
        }

        Object.keys(textChannelsCache).forEach(chKey => {
            const cat = textChannelCategoryCache[chKey] || "Text Channels";
            ensureGroup(cat).text.push(chKey);
        });
        Object.keys(voiceChannelsCache).forEach(chKey => {
            const cat = voiceChannelCategoryCache[chKey] || "Voice Channels";
            ensureGroup(cat).voice.push(chKey);
        });
        Object.keys(categoriesCache).forEach(catName => ensureGroup(catName));

        const sortedCatNames = Object.keys(groups).sort((a, b) => {
            const orderA = categoriesCache[a]?.order ?? 999999;
            const orderB = categoriesCache[b]?.order ?? 999999;
            if (orderA !== orderB) return orderA - orderB;
            return a.localeCompare(b);
        });

        sortedCatNames.forEach(catName => {
            const group = groups[catName];
            const isCollapsed = localStorage.getItem(`cowmilk_cat_collapsed_${catName}`) === "true";

            const block = document.createElement("div");
            block.classList.add("category-block");
            if (isCollapsed) block.classList.add("collapsed");

            const headerRow = document.createElement("div");
            headerRow.classList.add("category-header-row");
            headerRow.innerHTML = `
                <div class="category-header-left">
                    <span class="category-collapse-arrow">▼</span>
                    <span class="category">${escapeHTML(catName.toUpperCase())}</span>
                </div>
                <button class="category-delete-btn" title="Delete Category">🗑️</button>
            `;
            headerRow.addEventListener("click", (e) => {
                if (e.target.closest(".category-delete-btn")) return;
                block.classList.toggle("collapsed");
                localStorage.setItem(`cowmilk_cat_collapsed_${catName}`, block.classList.contains("collapsed"));
            });
            headerRow.querySelector(".category-delete-btn").addEventListener("click", (e) => {
                e.stopPropagation();
                if (group.text.length > 0 || group.voice.length > 0) {
                    alert("Move or delete all channels out of this category before deleting it.");
                    return;
                }
                if (confirm(`Delete empty category "${catName}"?`)) {
                    database.ref(`serverMetadata/categories/${catName}`).remove();
                }
            });

            const body = document.createElement("div");
            body.classList.add("category-body", "channel-list");

            group.text.forEach(chKey => body.appendChild(buildTextChannelRow(chKey)));
            group.voice.forEach(chKey => {
                body.appendChild(buildVoiceChannelRow(chKey));
                const participantsBox = document.createElement("div");
                participantsBox.classList.add("voice-channel-participants");
                participantsBox.id = `voice-participants-${chKey}`;
                body.appendChild(participantsBox);

                if (!watchedVoiceParticipantChannels.has(chKey)) {
                    watchedVoiceParticipantChannels.add(chKey);
                    database.ref(`voicePresence/${chKey}`).on("value", (psnap) => {
                        renderVoiceParticipants(chKey, psnap);
                    });
                }
            });

            block.appendChild(headerRow);
            block.appendChild(body);
            categorizedChannelListContainer.appendChild(block);

            group.text.forEach(chKey => {
                if (!watchedUnreadChannels.has(chKey)) {
                    watchedUnreadChannels.add(chKey);
                    watchChannelForUnread(chKey);
                } else {
                    updateChannelUnreadDot(chKey);
                }
            });
        });
    }

    function buildTextChannelRow(chKey) {
        const chElement = document.createElement("div");
        chElement.classList.add("channel");
        if (chKey === currentChannel) chElement.classList.add("active");
        chElement.setAttribute("data-ch", chKey);

        chElement.innerHTML = `
            <div class="channel-left-group">
                <span class="hash-symbol">#</span>
                <span>${escapeHTML(chKey)}</span>
            </div>
            <button class="delete-channel-trash" title="Delete Channel">🗑️</button>
        `;

        chElement.addEventListener("click", () => {
            if (currentChannel === chKey) return;
            currentChannel = chKey;
            if (channelHeaderTitle) channelHeaderTitle.textContent = chKey;
            updateChatInputLockPlaceholder();
            appContainer?.classList.remove("menu-open");
            activeReplyTargetId = null;
            if (replyPreviewBar) replyPreviewBar.style.display = "none";
            if (messageSearchInput) messageSearchInput.value = "";
            if (pinnedMessagesPanel) pinnedMessagesPanel.style.display = "none";

            document.querySelector(".channel.active")?.classList.remove("active");
            chElement.classList.add("active");

            syncChannelMessages(currentChannel);
            renderTypingIndicator();
            attachTtsListenerForChannel(currentChannel);
            watchPinnedMessagesForChannel(currentChannel);
            
            // Clear search when changing channels
            if (messageSearchInput) messageSearchInput.value = "";
            // Reset all message displays
            document.querySelectorAll(".message-wrapper-block").forEach(w => w.style.display = "");
        });

        chElement.querySelector(".delete-channel-trash").addEventListener("click", (e) => {
            e.stopPropagation();
            if (confirm(`Are you sure you want to permanently delete channel #${chKey}?`)) {
                database.ref(`serverMetadata/channels/${chKey}`).remove();
                database.ref(`serverMetadata/channelCategoryAssignment/${chKey}`).remove();
                database.ref(`channels/${chKey}`).remove();
                if (currentChannel === chKey) {
                    currentChannel = "welcome-and-rules";
                    database.ref("serverMetadata/channels/welcome-and-rules").set(true);
                }
            }
        });

        return chElement;
    }

    if (createNewCategoryActionBtn) {
        createNewCategoryActionBtn.addEventListener("click", () => {
            const rawName = prompt("Enter name for new category:");
            if (!rawName) return;
            const trimmed = rawName.trim();
            if (trimmed === "") return alert("Invalid category name.");
            database.ref(`serverMetadata/categories/${trimmed}`).set({ order: Date.now() });
        });
    }

    if (createNewChannelActionBtn) {
        createNewChannelActionBtn.addEventListener("click", () => {
            const rawName = prompt("Enter name for new text channel:");
            if (!rawName) return;
            const processedChannelName = rawName.toLowerCase().replace(/[^a-z0-9-_]/g, "-");
            if (processedChannelName.trim() === "") return alert("Invalid channel layout naming.");

            const rawCategory = prompt("Which category? (leave blank for default \"Text Channels\")");
            const categoryName = (rawCategory || "").trim();

            database.ref(`serverMetadata/channels/${processedChannelName}`).set(true);
            if (categoryName !== "") {
                database.ref(`serverMetadata/channelCategoryAssignment/${processedChannelName}`).set(categoryName);
                database.ref(`serverMetadata/categories/${categoryName}`).once("value", (snap) => {
                    if (!snap.exists()) database.ref(`serverMetadata/categories/${categoryName}`).set({ order: Date.now() });
                });
            }
        });
    }

    // --- 4b. VOICE CHANNEL SYSTEM (WebRTC mesh, signaled over Firebase) ---

    // Free public STUN server for NAT traversal. Works for most home networks.
    // If people on restrictive networks (school/corporate wifi) can't connect,
    // you'll need to add a TURN server here too, e.g.:
    // { urls: "turn:your-turn-server.com:3478", username: "...", credential: "..." }
    const RTC_ICE_SERVERS = {
        iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" }
        ]
    };

    let activeVoiceChannel = null;
    let localAudioStream = null;
    let voicePeerConnections = {};   // remoteUid -> RTCPeerConnection
    let voiceRemoteAudioEls = {};    // remoteUid -> <audio> element
    let voicePresenceListenerRef = null;
    let voiceSignalListenerRef = null;
    let isMicMuted = false;
    let isDeafened = false;

    function buildVoiceChannelRow(chKey) {
        const row = document.createElement("div");
        row.classList.add("voice-channel-row");
        if (chKey === activeVoiceChannel) row.classList.add("currently-joined");
        row.setAttribute("data-vc", chKey);

        row.innerHTML = `
            <div class="voice-channel-left-group">
                <span>🔊</span>
                <span>${escapeHTML(chKey)}</span>
            </div>
            <button class="delete-channel-trash-voice" title="Delete Voice Channel">🗑️</button>
        `;

        row.addEventListener("click", (e) => {
            if (e.target.closest(".delete-channel-trash-voice")) return;
            if (activeVoiceChannel === chKey) return;
            joinVoiceChannel(chKey);
        });

        row.querySelector(".delete-channel-trash-voice").addEventListener("click", (e) => {
            e.stopPropagation();
            if (confirm(`Delete voice channel "${chKey}"?`)) {
                if (activeVoiceChannel === chKey) leaveVoiceChannel();
                database.ref(`serverMetadata/voiceChannels/${chKey}`).remove();
                database.ref(`serverMetadata/voiceChannelCategoryAssignment/${chKey}`).remove();
                database.ref(`voicePresence/${chKey}`).remove();
            }
        });

        return row;
    }

    function renderVoiceParticipants(channelKey, snapshot) {
        const box = document.getElementById(`voice-participants-${channelKey}`);
        if (!box) return;
        box.innerHTML = "";
        
        const participants = [];
        snapshot.forEach(child => {
            participants.push({ uid: child.key, data: child.val() });
        });

        // Sort: show current user first, then others
        participants.sort((a, b) => {
            if (a.uid === mySessionUid) return -1;
            if (b.uid === mySessionUid) return 1;
            return a.data.username.localeCompare(b.data.username);
        });

        participants.forEach(({ uid, data: p }) => {
            const row = document.createElement("div");
            row.classList.add("voice-participant-row");
            if (p.muted) row.classList.add("is-muted-icon");

            const avatarHTML = p.avatarUrl
                ? `<img class="voice-participant-avatar" src="${escapeHTML(p.avatarUrl)}">`
                : `<div class="voice-participant-avatar-fallback">${p.username.charAt(0).toUpperCase()}</div>`;

            const isMe = uid === mySessionUid;
            row.innerHTML = `${avatarHTML}<span>${escapeHTML(p.username)}${isMe ? ' (you)' : ''}</span>`;
            box.appendChild(row);
        });
    }

    if (createNewVoiceChannelActionBtn) {
        createNewVoiceChannelActionBtn.addEventListener("click", () => {
            const rawName = prompt("Enter name for new voice channel:");
            if (!rawName) return;
            const trimmed = rawName.trim();
            if (trimmed === "") return alert("Invalid voice channel name.");

            const rawCategory = prompt("Which category? (leave blank for default \"Voice Channels\")");
            const categoryName = (rawCategory || "").trim();

            database.ref(`serverMetadata/voiceChannels/${trimmed}`).set(true);
            if (categoryName !== "") {
                database.ref(`serverMetadata/voiceChannelCategoryAssignment/${trimmed}`).set(categoryName);
                database.ref(`serverMetadata/categories/${categoryName}`).once("value", (snap) => {
                    if (!snap.exists()) database.ref(`serverMetadata/categories/${categoryName}`).set({ order: Date.now() });
                });
            }
        });
    }

    async function joinVoiceChannel(channelKey) {
        if (activeVoiceChannel) await leaveVoiceChannel();

        try {
            localAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (err) {
            alert("Couldn't access your microphone. Check your browser's mic permissions and try again.");
            return;
        }

        activeVoiceChannel = channelKey;
        isMicMuted = false;
        isDeafened = false;
        updateVoiceControlButtonsUI();

        if (voiceStatusBar) voiceStatusBar.style.display = "flex";
        if (voiceStatusChannelName) voiceStatusChannelName.textContent = channelKey;
        document.querySelectorAll(".voice-channel-row").forEach(r => {
            r.classList.toggle("currently-joined", r.getAttribute("data-vc") === channelKey);
        });

        // Snapshot who's already in the channel BEFORE I announce myself -
        // I am responsible for initiating offers to all of them. Anyone who
        // joins AFTER me will be responsible for initiating toward me instead,
        // which avoids both sides racing to offer each other at once ("glare").
        const alreadyPresentSnap = await database.ref(`voicePresence/${channelKey}`).once("value");
        const peersToOffer = [];
        alreadyPresentSnap.forEach(child => { if (child.key !== mySessionUid) peersToOffer.push(child.key); });

        const myVoiceRef = database.ref(`voicePresence/${channelKey}/${mySessionUid}`);
        myVoiceRef.onDisconnect().remove();
        await myVoiceRef.set({
            username: currentUser.username,
            avatarUrl: currentUser.avatarUrl,
            muted: false,
            joinedAt: Date.now()
        });

        // Listen for my incoming signaling messages (offers/answers/candidates from peers)
        voiceSignalListenerRef = database.ref(`voiceSignals/${channelKey}/${mySessionUid}`);
        voiceSignalListenerRef.on("child_added", async (snap) => {
            const signal = snap.val();
            await handleIncomingVoiceSignal(channelKey, signal);
            snap.ref.remove();
        });

        peersToOffer.forEach(remoteUid => initiateVoiceOfferTo(channelKey, remoteUid));

        // Watch for people leaving so I can tear down their connection. New
        // arrivals will initiate an offer to me on their own (see above), so
        // I don't need to react to child_added here.
        if (voicePresenceListenerRef) voicePresenceListenerRef.off();
        voicePresenceListenerRef = database.ref(`voicePresence/${channelKey}`);
        voicePresenceListenerRef.on("value", (snapshot) => {
            // Update participant list
            renderVoiceParticipants(channelKey, snapshot);
            
            // Update my mute status if it changed externally
            snapshot.forEach(child => {
                if (child.key === mySessionUid) {
                    const p = child.val();
                    if (p.muted !== isMicMuted) {
                        isMicMuted = p.muted || false;
                        if (localAudioStream) {
                            localAudioStream.getAudioTracks().forEach(track => track.enabled = !isMicMuted);
                        }
                        updateVoiceControlButtonsUI();
                    }
                }
            });
        });
        
        voicePresenceListenerRef.on("child_removed", (snap) => {
            teardownVoicePeerConnection(snap.key);
        });
    }

    function createVoicePeerConnection(channelKey, remoteUid) {
        const pc = new RTCPeerConnection(RTC_ICE_SERVERS);
        voicePeerConnections[remoteUid] = pc;

        localAudioStream.getTracks().forEach(track => pc.addTrack(track, localAudioStream));

        pc.onicecandidate = (event) => {
            if (event.candidate) {
                database.ref(`voiceSignals/${channelKey}/${remoteUid}`).push({
                    fromUid: mySessionUid,
                    type: "candidate",
                    payload: event.candidate.toJSON()
                });
            }
        };

        pc.ontrack = (event) => {
            let audioEl = voiceRemoteAudioEls[remoteUid];
            if (!audioEl) {
                audioEl = document.createElement("audio");
                audioEl.autoplay = true;
                audioEl.dataset.remoteUid = remoteUid;
                remoteAudioContainer?.appendChild(audioEl);
                voiceRemoteAudioEls[remoteUid] = audioEl;
            }
            audioEl.srcObject = event.streams[0];
            audioEl.muted = isDeafened;
        };

        pc.onconnectionstatechange = () => {
            if (["failed", "closed"].includes(pc.connectionState)) {
                teardownVoicePeerConnection(remoteUid);
            }
        };

        return pc;
    }

    async function initiateVoiceOfferTo(channelKey, remoteUid) {
        const pc = createVoicePeerConnection(channelKey, remoteUid);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        database.ref(`voiceSignals/${channelKey}/${remoteUid}`).push({
            fromUid: mySessionUid,
            type: "offer",
            payload: { sdp: offer.sdp, type: offer.type }
        });
    }

    async function handleIncomingVoiceSignal(channelKey, signal) {
        if (!signal || !activeVoiceChannel) return;
        const remoteUid = signal.fromUid;

        if (signal.type === "offer") {
            const pc = voicePeerConnections[remoteUid] || createVoicePeerConnection(channelKey, remoteUid);
            await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            database.ref(`voiceSignals/${channelKey}/${remoteUid}`).push({
                fromUid: mySessionUid,
                type: "answer",
                payload: { sdp: answer.sdp, type: answer.type }
            });
        } else if (signal.type === "answer") {
            const pc = voicePeerConnections[remoteUid];
            if (pc) await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
        } else if (signal.type === "candidate") {
            const pc = voicePeerConnections[remoteUid];
            if (pc) {
                try { await pc.addIceCandidate(new RTCIceCandidate(signal.payload)); } catch (e) { /* ignore late candidates */ }
            }
        }
    }

    function teardownVoicePeerConnection(remoteUid) {
        const pc = voicePeerConnections[remoteUid];
        if (pc) { pc.close(); delete voicePeerConnections[remoteUid]; }
        const audioEl = voiceRemoteAudioEls[remoteUid];
        if (audioEl) { audioEl.remove(); delete voiceRemoteAudioEls[remoteUid]; }
    }

    async function leaveVoiceChannel() {
        if (!activeVoiceChannel) return;
        const channelKey = activeVoiceChannel;

        voicePresenceListenerRef?.off();
        voiceSignalListenerRef?.off();
        database.ref(`voicePresence/${channelKey}/${mySessionUid}`).remove();
        database.ref(`voiceSignals/${channelKey}/${mySessionUid}`).remove();

        Object.keys(voicePeerConnections).forEach(teardownVoicePeerConnection);
        localAudioStream?.getTracks().forEach(track => track.stop());
        localAudioStream = null;

        activeVoiceChannel = null;
        if (voiceStatusBar) voiceStatusBar.style.display = "none";
        document.querySelectorAll(".voice-channel-row").forEach(r => r.classList.remove("currently-joined"));
    }

    function updateVoiceControlButtonsUI() {
        if (voiceMuteBtn) {
            voiceMuteBtn.textContent = isMicMuted ? "🔇" : "🎤";
            voiceMuteBtn.classList.toggle("active-off", isMicMuted);
        }
        if (voiceDeafenBtn) {
            voiceDeafenBtn.textContent = isDeafened ? "🔕" : "🎧";
            voiceDeafenBtn.classList.toggle("active-off", isDeafened);
        }
    }

    voiceMuteBtn?.addEventListener("click", () => {
        if (!localAudioStream) return;
        isMicMuted = !isMicMuted;
        localAudioStream.getAudioTracks().forEach(track => track.enabled = !isMicMuted);
        if (activeVoiceChannel) {
            database.ref(`voicePresence/${activeVoiceChannel}/${mySessionUid}/muted`).set(isMicMuted);
        }
        updateVoiceControlButtonsUI();
    });

    voiceDeafenBtn?.addEventListener("click", () => {
        isDeafened = !isDeafened;
        Object.values(voiceRemoteAudioEls).forEach(el => el.muted = isDeafened);
        // Deafening also mutes your own mic, same as Discord.
        if (isDeafened && localAudioStream) {
            isMicMuted = true;
            localAudioStream.getAudioTracks().forEach(track => track.enabled = false);
            if (activeVoiceChannel) database.ref(`voicePresence/${activeVoiceChannel}/${mySessionUid}/muted`).set(true);
        }
        updateVoiceControlButtonsUI();
    });

    voiceLeaveBtn?.addEventListener("click", () => leaveVoiceChannel());

    window.addEventListener("beforeunload", () => {
        if (activeVoiceChannel) leaveVoiceChannel();
    });

    // voice channel list rendering is now handled inside renderCategorizedSidebar()

    // --- 5. PROFILE SCREEN INITIALIZATION (username + PIN claim) ---
    if (confirmProfileBtn) {
        confirmProfileBtn.addEventListener("click", async () => {
            const enteredName = modalUsernameInput?.value.trim() || "Cowmilk";
            const enteredPin = modalPinInput?.value.trim() || "";
            const enteredAvatar = modalAvatarInput?.value.trim() || "";
            const enteredStatus = modalStatusInput?.value.trim() || "🎮 ROBLOX";

            if (enteredName === "") return alert("Username cannot be blank.");
            if (enteredPin.length < 4) return alert("Please choose a PIN with at least 4 characters. It locks your username so no one else can use it.");

            confirmProfileBtn.disabled = true;
            confirmProfileBtn.textContent = "Checking name...";

            try {
                const lowerName = enteredName.toLowerCase();
                const pinHash = await hashPin(enteredPin);
                const registryRef = database.ref(`usernameRegistry/${lowerName}`);
                const snap = await registryRef.once("value");

                if (snap.exists()) {
                    const record = snap.val();
                    if (record.pinHash !== pinHash) {
                        alert("That username is already claimed and this PIN doesn't match. Pick a different name, or enter the correct PIN.");
                        confirmProfileBtn.disabled = false;
                        confirmProfileBtn.textContent = "Join Server";
                        return;
                    }
                } else {
                    await registryRef.set({ pinHash: pinHash, claimedAt: Date.now() });
                }

                currentUser.username = enteredName;
                currentUser.avatarUrl = enteredAvatar;
                currentUser.status = enteredStatus;
                localStorage.setItem("cowmilk_last_username", enteredName);

                const imgAvatar = document.getElementById("globalUserAvatar");
                const placeholderAvatar = document.getElementById("globalUserAvatarPlaceholder");

                if (currentUser.avatarUrl !== "" && imgAvatar) {
                    imgAvatar.src = currentUser.avatarUrl;
                    imgAvatar.style.display = "block";
                    if (placeholderAvatar) placeholderAvatar.style.display = "none";
                } else if (placeholderAvatar) {
                    placeholderAvatar.textContent = currentUser.username.charAt(0).toUpperCase();
                    placeholderAvatar.style.display = "flex";
                    if (imgAvatar) imgAvatar.style.display = "none";
                }

                const globalUserEl = document.getElementById("globalUsername");
                const globalStatusEl = document.getElementById("globalUserStatus");
                if (globalUserEl) globalUserEl.textContent = currentUser.username;
                if (globalStatusEl) globalStatusEl.textContent = currentUser.status;

                if (openAdminPanelBtn) {
                    openAdminPanelBtn.style.display = ADMIN_USERNAMES.includes(currentUser.username.toLowerCase()) ? "flex" : "none";
                }

                if (identityModal) identityModal.style.display = "none";

                initializeUserPresence();
            } catch (err) {
                alert("Something went wrong connecting to the server. Try again.");
                confirmProfileBtn.disabled = false;
                confirmProfileBtn.textContent = "Join Server";
            }
        });
    }

    // Fire data synchronization on initial engine spin-up
    initializeCategorizedChannelSidebar();
    syncChannelMessages(currentChannel);
    watchPinnedMessagesForChannel(currentChannel);

    // --- PINNED MESSAGES SYSTEM ---
    function watchPinnedMessagesForChannel(channelKey) {
        if (currentPinnedListenerRef) currentPinnedListenerRef.off();
        currentPinnedListenerRef = database.ref(`channels/${channelKey}`).orderByChild("pinned").equalTo(true);
        currentPinnedListenerRef.on("value", (snapshot) => {
            latestPinnedMessagesData = snapshot.val() || {};
            renderPinnedMessagesPanel();
        });
    }

    function renderPinnedMessagesPanel() {
        const pinnedIds = Object.keys(latestPinnedMessagesData);

        if (pinnedCountBadge) {
            if (pinnedIds.length > 0) {
                pinnedCountBadge.textContent = pinnedIds.length;
                pinnedCountBadge.style.display = "inline-block";
            } else {
                pinnedCountBadge.style.display = "none";
            }
        }

        if (!pinnedPanelList) return;
        pinnedPanelList.innerHTML = "";

        if (pinnedIds.length === 0) {
            pinnedPanelList.innerHTML = `<div class="pinned-empty-note">No pinned messages yet in #${escapeHTML(currentChannel)}.<br>Hover a message and click 📌 to pin it.</div>`;
            return;
        }

        pinnedIds.forEach(msgId => {
            const msg = latestPinnedMessagesData[msgId];
            const item = document.createElement("div");
            item.classList.add("pinned-item");
            item.innerHTML = `
                <div class="pinned-item-meta">
                    <span class="pinned-item-username">${escapeHTML(msg.username)}</span>
                    <button class="pinned-item-unpin-btn">Unpin</button>
                </div>
                <div class="pinned-item-text">${msg.text ? escapeHTML(msg.text) : "[Attachment]"}</div>
            `;
            item.querySelector(".pinned-item-unpin-btn").addEventListener("click", () => {
                database.ref(`channels/${currentChannel}/${msgId}/pinned`).remove();
                postSystemMessage(`📌 Unpinned a message from ${msg.username}`);
            });
            pinnedPanelList.appendChild(item);
        });
    }

    pinnedMessagesBtn?.addEventListener("click", () => {
        if (!pinnedMessagesPanel) return;
        pinnedMessagesPanel.style.display = pinnedMessagesPanel.style.display === "none" ? "flex" : "none";
    });
    closePinnedPanelBtn?.addEventListener("click", () => {
        if (pinnedMessagesPanel) pinnedMessagesPanel.style.display = "none";
    });

    function parseShortcodes(text) {
        let processedText = text;
        for (const [code, emoji] of Object.entries(EMOJI_SHORTCODES)) {
            processedText = processedText.replace(new RegExp(code, 'gi'), emoji);
        }
        return processedText;
    }

    // --- 6. ATTACH IMAGE DATA LOADER (+ drag & drop) ---
    function sendImageAttachmentFile(file) {
        if (!file || !file.type.startsWith("image/")) return;
        if (localMuteRegistry[currentUser.username.toLowerCase()]) {
            alert("You are muted and cannot send files.");
            return;
        }
        if (isChannelLockedForMe(currentChannel)) {
            postSystemMessage(`🔒 #${currentChannel} is locked. Only admins can post here right now.`);
            return;
        }
        if (file.size > 8 * 1024 * 1024) {
            alert("That image is a bit large (over 8MB) — try a smaller one so it doesn't slow down the chat for everyone.");
            return;
        }

        const fileReader = new FileReader();
        fileReader.onload = () => {
            const now = new Date();
            const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            database.ref(`channels/${currentChannel}`).push({
                username: currentUser.username,
                avatarUrl: currentUser.avatarUrl,
                time: `Today at ${timeString}`,
                timestamp: Date.now(),
                text: "",
                imageUrl: fileReader.result,
                edited: false
            });
        };
        fileReader.readAsDataURL(file);
    }

    if (imageAttachmentFileInput) {
        imageAttachmentFileInput.addEventListener("change", (e) => {
            const file = e.target.files[0];
            sendImageAttachmentFile(file);
            imageAttachmentFileInput.value = "";
        });
    }

    if (chatMessagesContainer) {
        let dragCounter = 0;

        chatMessagesContainer.addEventListener("dragenter", (e) => {
            e.preventDefault();
            if (!e.dataTransfer?.types?.includes("Files")) return;
            dragCounter++;
            dragDropOverlay?.classList.add("active");
        });
        chatMessagesContainer.addEventListener("dragover", (e) => {
            e.preventDefault();
        });
        chatMessagesContainer.addEventListener("dragleave", (e) => {
            e.preventDefault();
            dragCounter = Math.max(0, dragCounter - 1);
            if (dragCounter === 0) dragDropOverlay?.classList.remove("active");
        });
        chatMessagesContainer.addEventListener("drop", (e) => {
            e.preventDefault();
            dragCounter = 0;
            dragDropOverlay?.classList.remove("active");

            const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith("image/"));
            if (files.length === 0) return;
            files.forEach(sendImageAttachmentFile);
        });
    }

    // --- 7. INTERFACE EVENT LISTENERS ---
    if (emojiMenuBtn) {
        emojiMenuBtn.addEventListener("click", (e) => { 
            e.stopPropagation(); 
            emojiPickerTray?.classList.toggle("active"); 
        });
    }
    document.querySelectorAll(".emoji-picker-tray span").forEach(emojiSpan => {
        emojiSpan.addEventListener("click", () => {
            if (chatInput) {
                chatInput.value += emojiSpan.textContent;
                chatInput.focus();
            }
        });
    });
    document.addEventListener("click", () => {
        emojiPickerTray?.classList.remove("active");
        gifPickerTray?.classList.remove("active");
        document.querySelectorAll(".reaction-picker-tray").forEach(t => t.remove());
    });
    cancelReplyBtn?.addEventListener("click", () => { activeReplyTargetId = null; if (replyPreviewBar) replyPreviewBar.style.display = "none"; });
    closeForwardModalBtn?.addEventListener("click", () => { if (forwardModal) forwardModal.style.display = "none"; messageToForwardData = null; });
    menuToggleBtn?.addEventListener("click", () => appContainer?.classList.add("menu-open"));
    menuOverlay?.addEventListener("click", () => appContainer?.classList.remove("menu-open"));

    // --- GIF PICKER (powered by Tenor) ---
    let gifSearchDebounceTimer = null;

    gifMenuBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        emojiPickerTray?.classList.remove("active");
        const willOpen = !gifPickerTray?.classList.contains("active");
        gifPickerTray?.classList.toggle("active");
        if (willOpen && gifResultsGrid && gifResultsGrid.innerHTML === "") {
            loadGifResults("");
        }
    });
    gifPickerTray?.addEventListener("click", (e) => e.stopPropagation());

    gifSearchInput?.addEventListener("input", () => {
        clearTimeout(gifSearchDebounceTimer);
        gifSearchDebounceTimer = setTimeout(() => {
            loadGifResults(gifSearchInput.value.trim());
        }, 400);
    });

    async function loadGifResults(query) {
        if (!gifResultsGrid) return;

        if (!TENOR_API_KEY || TENOR_API_KEY === "YOUR_TENOR_API_KEY") {
            gifResultsGrid.innerHTML = `<div class="gif-picker-note">GIF search needs a free Tenor API key.<br>Get one at tenor.com/gifapi and paste it into the <code>TENOR_API_KEY</code> constant near the top of script.js.</div>`;
            return;
        }

        gifResultsGrid.innerHTML = `<div class="gif-picker-note">Loading GIFs...</div>`;

        try {
            const endpoint = query
                ? `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(query)}&key=${TENOR_API_KEY}&client_key=cowmilk_chat&limit=24&media_filter=gif`
                : `https://tenor.googleapis.com/v2/featured?key=${TENOR_API_KEY}&client_key=cowmilk_chat&limit=24&media_filter=gif`;

            const response = await fetch(endpoint);
            const data = await response.json();
            const results = data.results || [];

            if (results.length === 0) {
                gifResultsGrid.innerHTML = `<div class="gif-picker-note">No GIFs found. Try a different search.</div>`;
                return;
            }

            gifResultsGrid.innerHTML = "";
            results.forEach(gif => {
                const previewUrl = gif.media_formats?.tinygif?.url || gif.media_formats?.gif?.url;
                const fullUrl = gif.media_formats?.gif?.url;
                if (!previewUrl || !fullUrl) return;

                const thumb = document.createElement("img");
                thumb.classList.add("gif-result-thumb");
                thumb.src = previewUrl;
                thumb.loading = "lazy";
                thumb.addEventListener("click", () => {
                    sendGifMessage(fullUrl);
                    gifPickerTray?.classList.remove("active");
                });
                gifResultsGrid.appendChild(thumb);
            });
        } catch (err) {
            gifResultsGrid.innerHTML = `<div class="gif-picker-note">Couldn't reach Tenor right now. Check your connection and try again.</div>`;
        }
    }

    function sendGifMessage(gifUrl) {
        if (localMuteRegistry[currentUser.username.toLowerCase()]) {
            alert("You are muted and cannot send GIFs.");
            return;
        }
        if (isChannelLockedForMe(currentChannel)) {
            postSystemMessage(`🔒 #${currentChannel} is locked. Only admins can post here right now.`);
            return;
        }
        const now = new Date();
        const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        database.ref(`channels/${currentChannel}`).push({
            username: currentUser.username,
            avatarUrl: currentUser.avatarUrl,
            time: `Today at ${timeString}`,
            timestamp: Date.now(),
            text: "",
            imageUrl: gifUrl,
            isGif: true,
            edited: false
        });
    }

    // --- IMAGE LIGHTBOX (click an image to inspect it larger) ---
    chatMessagesContainer?.addEventListener("click", (e) => {
        if (!e.target.classList.contains("msg-image-embed")) return;
        openImageLightbox(e.target.src, e.target.dataset.uploader || "Unknown", e.target.dataset.uploadtime || "");
    });

    function openImageLightbox(src, uploader, time) {
        if (!imageLightboxOverlay) return;
        if (lightboxImage) lightboxImage.src = src;
        if (lightboxUploader) lightboxUploader.textContent = uploader;
        if (lightboxTime) lightboxTime.textContent = time;
        if (lightboxOpenOriginal) lightboxOpenOriginal.href = src;
        imageLightboxOverlay.style.display = "flex";
    }
    lightboxCloseBtn?.addEventListener("click", () => { if (imageLightboxOverlay) imageLightboxOverlay.style.display = "none"; });
    imageLightboxOverlay?.addEventListener("click", (e) => {
        if (e.target === imageLightboxOverlay) imageLightboxOverlay.style.display = "none";
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && imageLightboxOverlay && imageLightboxOverlay.style.display === "flex") {
            imageLightboxOverlay.style.display = "none";
        }
    });

    // --- Message search (filters currently loaded messages in this channel) ---
    messageSearchInput?.addEventListener("input", () => {
        const query = messageSearchInput.value.trim().toLowerCase();
        document.querySelectorAll(".message-wrapper-block").forEach(wrapper => {
            if (query === "") {
                wrapper.style.display = "";
                return;
            }
            const textEl = wrapper.querySelector(".msg-text, .msg-system-notice");
            const usernameEl = wrapper.querySelector(".msg-username");
            const combined = ((textEl?.textContent || "") + " " + (usernameEl?.textContent || "")).toLowerCase();
            wrapper.style.display = combined.includes(query) ? "" : "none";
        });
    });

    // --- Admin panel open/close ---
    openAdminPanelBtn?.addEventListener("click", () => {
        if (!ADMIN_USERNAMES.includes(currentUser.username.toLowerCase())) return;
        renderAdminPanel();
        if (adminPanelModal) adminPanelModal.style.display = "flex";
    });
    closeAdminPanelBtn?.addEventListener("click", () => { if (adminPanelModal) adminPanelModal.style.display = "none"; });

    // --- Admin Panel: Purge ---
    adminPurgeBtn?.addEventListener("click", () => {
        const amount = parseInt(adminPurgeAmount?.value, 10);
        if (isNaN(amount) || amount <= 0) return alert("Enter a valid amount.");
        database.ref(`channels/${currentChannel}`).orderByKey().limitToLast(amount).once("value", (snapshot) => {
            if (!snapshot.exists()) return;
            let updates = {};
            snapshot.forEach(child => { updates[child.key] = null; });
            database.ref(`channels/${currentChannel}`).update(updates).then(() => {
                postSystemMessage(`🧹 Administrative Action: Wiped last ${amount} messages via Admin Panel.`);
            });
        });
    });

    // --- Admin Panel: Clear User ---
    adminClearUserBtn?.addEventListener("click", () => {
        const targetUser = adminClearUserInput?.value.trim();
        if (!targetUser) return alert("Enter a username to clear messages from.");
        const lowerTarget = targetUser.toLowerCase();
        database.ref(`channels/${currentChannel}`).limitToLast(200).once("value", (snapshot) => {
            let updates = {};
            let count = 0;
            snapshot.forEach(child => {
                const val = child.val();
                if (val.username && val.username.toLowerCase() === lowerTarget) {
                    updates[child.key] = null;
                    count++;
                }
            });
            if (count === 0) {
                postSystemMessage(`No recent messages found from @${targetUser} in this channel.`);
                return;
            }
            database.ref(`channels/${currentChannel}`).update(updates).then(() => {
                postSystemMessage(`🧹 Cleared ${count} message(s) from @${targetUser} in #${currentChannel}.`);
                adminClearUserInput.value = "";
            });
        });
    });

    // --- Admin Panel: Slowmode ---
    adminSlowmodeBtn?.addEventListener("click", () => {
        const seconds = parseInt(adminSlowmodeSeconds?.value, 10);
        if (isNaN(seconds) || seconds < 0) return alert("Enter a valid number of seconds (0 to disable).");
        database.ref(`serverMetadata/channelSettings/${currentChannel}/slowmodeSeconds`).set(seconds).then(() => {
            postSystemMessage(seconds === 0
                ? `🐢 Slowmode disabled in #${currentChannel}.`
                : `🐢 Slowmode set to ${seconds}s in #${currentChannel}.`);
            renderAdminPanel();
        });
    });

    // --- Admin Panel: Lock Toggle ---
    adminLockToggleBtn?.addEventListener("click", () => {
        const currentLockState = channelSettingsCache[currentChannel]?.locked === true;
        const newState = !currentLockState;
        database.ref(`serverMetadata/channelSettings/${currentChannel}/locked`).set(newState).then(() => {
            postSystemMessage(newState 
                ? `🔒 #${currentChannel} is now locked. Only admins can send messages.`
                : `🔓 #${currentChannel} has been unlocked.`);
            renderAdminPanel();
        });
    });

    function renderAdminPanel() {
        // Update lock button state
        const isLocked = channelSettingsCache[currentChannel]?.locked === true;
        if (adminLockToggleBtn) {
            adminLockToggleBtn.textContent = isLocked ? "🔒 Locked: On" : "🔓 Locked: Off";
        }

        // Update slowmode input
        const slowmode = channelSettingsCache[currentChannel]?.slowmodeSeconds || 0;
        if (adminSlowmodeSeconds) {
            adminSlowmodeSeconds.value = slowmode;
        }

        // Muted users list
        if (adminMutedList) {
            adminMutedList.innerHTML = "";
            const mutedNames = Object.keys(localMuteRegistry);
            if (mutedNames.length === 0) {
                adminMutedList.innerHTML = `<div class="admin-list-row">No muted users</div>`;
            } else {
                mutedNames.forEach(name => {
                    const row = document.createElement("div");
                    row.classList.add("admin-list-row");
                    row.innerHTML = `<span>@${escapeHTML(name)}</span>`;
                    const unmuteBtn = document.createElement("button");
                    unmuteBtn.textContent = "Unmute";
                    unmuteBtn.addEventListener("click", () => {
                        database.ref(`mutedUsers/${name}`).remove().then(renderAdminPanel);
                    });
                    row.appendChild(unmuteBtn);
                    adminMutedList.appendChild(row);
                });
            }
        }

        // Channel delete list
        if (adminChannelDeleteList) {
            adminChannelDeleteList.innerHTML = "";
            database.ref("serverMetadata/channels").once("value", (snapshot) => {
                snapshot.forEach(child => {
                    const chKey = child.key;
                    if (chKey === currentChannel) return; // Can't delete current channel
                    const row = document.createElement("div");
                    row.classList.add("admin-list-row");
                    row.innerHTML = `<span># ${escapeHTML(chKey)}</span>`;
                    const delBtn = document.createElement("button");
                    delBtn.textContent = "Delete";
                    delBtn.addEventListener("click", () => {
                        if (confirm(`Delete #${chKey}?`)) {
                            database.ref(`serverMetadata/channels/${chKey}`).remove();
                            database.ref(`channels/${chKey}`).remove();
                            renderAdminPanel();
                        }
                    });
                    row.appendChild(delBtn);
                    adminChannelDeleteList.appendChild(row);
                });
            });
        }
    }

    // --- 7b. TYPING INDICATOR SYSTEM ---
    if (chatInput) {
        chatInput.addEventListener("input", () => {
            database.ref(`typing/${mySessionUid}`).set({
                username: currentUser.username,
                channel: currentChannel,
                ts: Date.now()
            });
            database.ref(`typing/${mySessionUid}`).onDisconnect().remove();

            clearTimeout(typingTimeout);
            typingTimeout = setTimeout(() => {
                database.ref(`typing/${mySessionUid}`).remove();
            }, 3000);
        });
    }

    database.ref("typing").on("value", (snapshot) => {
        latestTypingSnapshotData = snapshot;
        renderTypingIndicator();
    });

    function renderTypingIndicator() {
        if (!typingIndicatorBar || !latestTypingSnapshotData) return;
        const typers = [];
        const now = Date.now();
        latestTypingSnapshotData.forEach(child => {
            const t = child.val();
            if (child.key !== mySessionUid && t.channel === currentChannel && (now - t.ts) < 4000) {
                typers.push(t.username);
            }
        });
        if (typers.length === 0) {
            typingIndicatorBar.textContent = "";
        } else if (typers.length === 1) {
            typingIndicatorBar.textContent = `${typers[0]} is typing...`;
        } else if (typers.length <= 3) {
            typingIndicatorBar.textContent = `${typers.join(", ")} are typing...`;
        } else {
            typingIndicatorBar.textContent = `Several people are typing...`;
        }
    }

    // --- 7b2. TEXT-TO-SPEECH BROADCAST SYSTEM ---
    // Listens for !tts broadcasts on the currently open channel and speaks
    // them aloud using the browser's built-in speech synthesis, for anyone
    // who currently has that channel open.
    let ttsSpeechQueue = [];
    let isSpeakingTts = false;
    let currentTtsChannelListenerRef = null;
    let isTtsMutedLocally = localStorage.getItem("cowmilk_tts_muted") === "true";

    function updateTtsMuteButtonUI() {
        if (!ttsMuteToggleBtn) return;
        ttsMuteToggleBtn.textContent = isTtsMutedLocally ? "🔇" : "🔊";
        ttsMuteToggleBtn.classList.toggle("muted", isTtsMutedLocally);
        ttsMuteToggleBtn.title = isTtsMutedLocally
            ? "TTS broadcasts muted for you — click to unmute"
            : "Mute incoming TTS broadcasts for me";
    }
    updateTtsMuteButtonUI();

    ttsMuteToggleBtn?.addEventListener("click", () => {
        isTtsMutedLocally = !isTtsMutedLocally;
        localStorage.setItem("cowmilk_tts_muted", String(isTtsMutedLocally));
        updateTtsMuteButtonUI();
        if (isTtsMutedLocally) {
            ttsSpeechQueue = [];
            window.speechSynthesis?.cancel();
            isSpeakingTts = false;
        }
    });

    function speakNextInTtsQueue() {
        if (isSpeakingTts || ttsSpeechQueue.length === 0) return;
        if (!window.speechSynthesis) { ttsSpeechQueue = []; return; }

        isSpeakingTts = true;
        const next = ttsSpeechQueue.shift();
        const utterance = new SpeechSynthesisUtterance(`${next.username} says: ${next.text}`);
        utterance.rate = 1;
        utterance.onend = () => { isSpeakingTts = false; speakNextInTtsQueue(); };
        utterance.onerror = () => { isSpeakingTts = false; speakNextInTtsQueue(); };
        window.speechSynthesis.speak(utterance);
    }

    function attachTtsListenerForChannel(channelKey) {
        if (currentTtsChannelListenerRef) currentTtsChannelListenerRef.off();
        currentTtsChannelListenerRef = database.ref(`ttsBroadcast/${channelKey}`);

        currentTtsChannelListenerRef.limitToLast(1).on("child_added", (snapshot) => {
            if (isTtsMutedLocally) return;
            const entry = snapshot.val();
            if (!entry || entry.ts < sessionTtsStartTime) return; // ignore old/stale broadcasts on load
            ttsSpeechQueue.push(entry);
            speakNextInTtsQueue();
        });
    }
    attachTtsListenerForChannel(currentChannel);

    // --- 7c. UNREAD CHANNEL TRACKING ---
    function getLastReadTimestamp(channelKey) {
        return parseInt(localStorage.getItem(`cowmilk_lastRead_${channelKey}`) || "0", 10);
    }
    function setLastReadTimestamp(channelKey, ts) {
        localStorage.setItem(`cowmilk_lastRead_${channelKey}`, String(ts));
    }

    function watchChannelForUnread(channelKey) {
        database.ref(`channels/${channelKey}`).orderByChild("timestamp").limitToLast(1)
            .on("value", (snapshot) => {
                let latestTs = 0;
                snapshot.forEach(child => {
                    const val = child.val();
                    if (val && val.timestamp) latestTs = val.timestamp;
                });
                channelLastMessageTimestamps[channelKey] = latestTs;
                updateChannelUnreadDot(channelKey);
            });
    }

    function updateChannelUnreadDot(channelKey) {
        if (!categorizedChannelListContainer) return;
        const chElement = categorizedChannelListContainer.querySelector(`[data-ch="${CSS.escape(channelKey)}"]`);
        if (!chElement) return;

        const lastRead = getLastReadTimestamp(channelKey);
        const latestTs = channelLastMessageTimestamps[channelKey] || 0;
        const isUnread = channelKey !== currentChannel && latestTs > lastRead;

        let dot = chElement.querySelector(".channel-unread-dot");
        if (isUnread) {
            chElement.classList.add("has-unread");
            if (!dot) {
                dot = document.createElement("span");
                dot.classList.add("channel-unread-dot");
                chElement.querySelector(".channel-left-group")?.appendChild(dot);
            }
        } else {
            chElement.classList.remove("has-unread");
            dot?.remove();
        }
    }

    // --- 8. MESSAGE RENDERING ---
    function renderMessages(channelKey, snapshot) {
        if (!chatMessagesContainer) return;
        chatMessagesContainer.innerHTML = "";
        if (!snapshot.exists()) {
            if (channelKey === currentChannel) {
                setLastReadTimestamp(channelKey, Date.now());
                updateChannelUnreadDot(channelKey);
            }
            return;
        }

        snapshot.forEach(childSnapshot => {
            const msgId = childSnapshot.key;
            const msg = childSnapshot.val();
            
            const messageWrapper = document.createElement("div");
            messageWrapper.classList.add("message-wrapper-block");

            let replyLineHTML = msg.replyTo ? `
                <div class="message-reply-header">
                     replied to <strong>${escapeHTML(msg.replyTo.username)}</strong>: "${escapeHTML(msg.replyTo.snippet)}"
                </div>
            ` : "";

            const isBot = msg.username.includes("🤖");
            const isSystemNotice = msg.systemNotice === true;
            const editedBadgeHTML = msg.edited ? `<span class="msg-edited-tag">(edited)</span>` : '';
            const forwardedBadgeHTML = msg.forwarded ? `<span class="msg-forwarded-tag">Forwarded</span>` : '';
            const ttsBadgeHTML = msg.ttsMessage ? `<span class="msg-tts-tag">🔊 Spoken aloud</span>` : '';
            const pinnedBadgeHTML = msg.pinned ? `<span class="msg-pinned-tag">📌 Pinned</span>` : '';
            let mediaEmbedHTML = msg.imageUrl ? `<img src="${escapeHTML(msg.imageUrl)}" class="msg-image-embed" data-uploader="${escapeHTML(msg.username)}" data-uploadtime="${escapeHTML(msg.time)}">` : '';

            const mentionsMe = !isSystemNotice && msg.text &&
                msg.text.toLowerCase().includes("@" + currentUser.username.toLowerCase());

            let userAvatarHTML = msg.avatarUrl && msg.avatarUrl !== "" 
                ? `<img class="message-avatar" src="${escapeHTML(msg.avatarUrl)}">` 
                : `<div class="message-avatar" style="background-color:#5865f2; display:flex; align-items:center; justify-content:center; font-weight:bold; color:white; font-size:16px;">${msg.username.charAt(0).toUpperCase()}</div>`;

            const modifyToolsHTML = (!isBot && !isSystemNotice) ? `
                <button class="action-btn edit-btn" title="Edit Message">✏️</button>
                <button class="action-btn delete-btn" title="Delete Message">🗑️</button>
            ` : '';

            const reactBtnHTML = !isSystemNotice ? `<button class="action-btn react-btn" title="Add Reaction">🙂</button>` : '';
            const pinBtnHTML = !isSystemNotice ? `<button class="action-btn pin-btn" title="${msg.pinned ? 'Unpin Message' : 'Pin Message'}">📌</button>` : '';

            const linkPreviewHTML = !isSystemNotice ? buildLinkPreviewHTML(msg.text) : '';

            let reactionsRowHTML = "";
            if (msg.reactions) {
                const pills = Object.keys(msg.reactions).map(emoji => {
                    const reactors = msg.reactions[emoji] || {};
                    const count = Object.keys(reactors).length;
                    if (count === 0) return "";
                    const mineClass = reactors[mySessionUid] ? "mine" : "";
                    return `<div class="reaction-pill ${mineClass}" data-emoji="${escapeHTML(emoji)}">${emoji} <span>${count}</span></div>`;
                }).filter(Boolean).join("");
                if (pills) reactionsRowHTML = `<div class="reactions-row">${pills}</div>`;
            }

            let contentBodyHTML = isSystemNotice 
                ? `<p class="msg-system-notice">${escapeHTML(msg.text)}</p>` 
                : `<p class="msg-text">${linkifyAndMentionify(msg.text)}</p>`;

            messageWrapper.innerHTML = `
                ${replyLineHTML}
                <div class="message ${mentionsMe ? 'mentions-me' : ''}" data-id="${msgId}">
                    ${userAvatarHTML}
                    <div class="message-content">
                        <div class="message-meta">
                            <span class="msg-username">${escapeHTML(msg.username)}</span>
                            <span class="msg-timestamp">${msg.time} ${editedBadgeHTML} ${forwardedBadgeHTML} ${ttsBadgeHTML} ${pinnedBadgeHTML}</span>
                        </div>
                        ${contentBodyHTML}
                        ${mediaEmbedHTML}
                        ${linkPreviewHTML}
                        ${reactionsRowHTML}
                    </div>
                    <div class="message-actions" style="${isSystemNotice ? 'display:none !important;' : ''}">
                        ${reactBtnHTML}
                        ${pinBtnHTML}
                        <button class="action-btn reply-btn" title="Reply">↩️</button>
                        <button class="action-btn forward-btn" title="Forward">➡️</button>
                        ${modifyToolsHTML}
                    </div>
                </div>
            `;

            const pinBtnEl = messageWrapper.querySelector(".pin-btn");
            if (pinBtnEl) {
                pinBtnEl.addEventListener("click", () => {
                    if (msg.pinned) {
                        database.ref(`channels/${currentChannel}/${msgId}/pinned`).remove();
                        postSystemMessage(`📌 Unpinned a message from ${msg.username}`);
                    } else {
                        database.ref(`channels/${currentChannel}/${msgId}/pinned`).set(true);
                        postSystemMessage(`📌 Pinned a message from ${msg.username}`);
                    }
                });
            }

            messageWrapper.querySelector(".reply-btn").addEventListener("click", () => {
                activeReplyTargetId = msgId;
                if (replyTargetUsername) replyTargetUsername.textContent = msg.username;
                if (replyTargetSnippet) replyTargetSnippet.textContent = msg.text ? msg.text : "Attachment File";
                if (replyPreviewBar) replyPreviewBar.style.display = "flex";
                chatInput?.focus();
            });

            messageWrapper.querySelector(".forward-btn").addEventListener("click", () => {
                messageToForwardData = msg;
                openForwardTargetSelectionDialog();
            });

            const reactBtnEl = messageWrapper.querySelector(".react-btn");
            if (reactBtnEl) {
                reactBtnEl.addEventListener("click", (e) => {
                    e.stopPropagation();
                    document.querySelectorAll(".reaction-picker-tray").forEach(t => t.remove());
                    const tray = document.createElement("div");
                    tray.classList.add("reaction-picker-tray");
                    REACTION_EMOJI_SET.forEach(emoji => {
                        const span = document.createElement("span");
                        span.textContent = emoji;
                        span.addEventListener("click", (ev) => {
                            ev.stopPropagation();
                            toggleReaction(msgId, emoji);
                            tray.remove();
                        });
                        tray.appendChild(span);
                    });
                    messageWrapper.querySelector(".message").appendChild(tray);
                });
            }

            messageWrapper.querySelectorAll(".reaction-pill").forEach(pill => {
                pill.addEventListener("click", () => {
                    toggleReaction(msgId, pill.getAttribute("data-emoji"));
                });
            });

            if (!isBot && !isSystemNotice) {
                messageWrapper.querySelector(".delete-btn").addEventListener("click", () => {
                    if (confirm("Delete this message?")) database.ref(`channels/${currentChannel}/${msgId}`).remove();
                });
                messageWrapper.querySelector(".edit-btn").addEventListener("click", () => {
                    const newText = prompt("Edit your message:", msg.text);
                    if (newText !== null && newText.trim() !== "") {
                        database.ref(`channels/${currentChannel}/${msgId}`).update({
                            text: parseShortcodes(newText.trim()),
                            edited: true
                        }).then(() => {
                            postSystemMessage(`✏️ ${msg.username} edited a message`);
                        });
                    }
                });
            }
            chatMessagesContainer.appendChild(messageWrapper);
        });
        chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;

        if (channelKey === currentChannel) {
            setLastReadTimestamp(channelKey, Date.now());
            updateChannelUnreadDot(channelKey);
        }
    }

    function toggleReaction(msgId, emoji) {
        const reactionRef = database.ref(`channels/${currentChannel}/${msgId}/reactions/${emoji}/${mySessionUid}`);
        reactionRef.once("value", (snap) => {
            if (snap.exists()) {
                reactionRef.remove();
            } else {
                reactionRef.set(true);
            }
        });
    }

    function openForwardTargetSelectionDialog() {
        if (!forwardChannelListContainer) return;
        forwardChannelListContainer.innerHTML = "";
        if (forwardModal) forwardModal.style.display = "flex";

        database.ref("serverMetadata/channels").once("value", (snapshot) => {
            snapshot.forEach(childCh => {
                const chName = childCh.key;
                if (chName !== currentChannel) {
                    const row = document.createElement("div");
                    row.classList.add("forward-target-row");
                    row.textContent = `# ${chName}`;
                    row.addEventListener("click", () => {
                        if (messageToForwardData) {
                            const now = new Date();
                            const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                            database.ref(`channels/${chName}`).push({
                                username: messageToForwardData.username,
                                avatarUrl: messageToForwardData.avatarUrl,
                                time: `Today at ${timeString}`,
                                timestamp: Date.now(),
                                text: messageToForwardData.text,
                                imageUrl: messageToForwardData.imageUrl || "",
                                forwarded: true, 
                                edited: false
                            });
                            if (forwardModal) forwardModal.style.display = "none";
                            messageToForwardData = null;
                            alert(`Message forwarded to #${chName}`);
                        }
                    });
                    forwardChannelListContainer.appendChild(row);
                }
            });
        });
    }

    function syncChannelMessages(channelKey) {
        if (currentLiveListener) database.ref(`channels/${currentChannel}`).off();
        currentLiveListener = database.ref(`channels/${channelKey}`).on('value', (snapshot) => {
            renderMessages(channelKey, snapshot);
        });
    }

    // --- 9. ADMINISTRATIVE COMMAND SYSTEM ---
    function handleAdminCommands(inputText) {
        const parts = inputText.trim().split(" ");
        const command = parts[0].toLowerCase();

        if (command === "!purge" || command === "!mute" || command === "!slowmode" ||
            command === "!lock" || command === "!unlock" || command === "!clearuser" || command === "!announce") {
            if (!ADMIN_USERNAMES.includes(currentUser.username.toLowerCase())) {
                postSystemMessage(`⛔ Access Denied: @${currentUser.username} does not have permission to run **${command}**.`);
                return true;
            }
        }

        if (command === "!purge") {
            const amount = parseInt(parts[1], 10);
            if (isNaN(amount) || amount <= 0) {
                postSystemMessage(`⚠️ Usage instruction error: Type **!purge 10** to wipe trailing logs.`);
                return true;
            }

            database.ref(`channels/${currentChannel}`).orderByKey().limitToLast(amount).once("value", (snapshot) => {
                if (!snapshot.exists()) return;
                let updates = {};
                snapshot.forEach(child => {
                    updates[child.key] = null;
                });
                database.ref(`channels/${currentChannel}`).update(updates).then(() => {
                    postSystemMessage(`🧹 Administrative Action: Wiped last ${amount} messages inside this log channel.`);
                });
            });
            return true;
        }

        if (command === "!mute") {
            let targetUser = parts.slice(1).join(" ").replace("@", "").trim();
            if (targetUser === "") {
                postSystemMessage(`⚠️ Usage instruction error: Type **!mute @Username** to toggle communication flags.`);
                return true;
            }
            
            const lowerTarget = targetUser.toLowerCase();
            if (localMuteRegistry[lowerTarget]) {
                database.ref(`mutedUsers/${lowerTarget}`).remove().then(() => {
                    postSystemMessage(`**🔊 Server Access Restored:** Unmuted @${targetUser}. They can now write messages.`);
                });
            } else {
                database.ref(`mutedUsers/${lowerTarget}`).set(true).then(() => {
                    postSystemMessage(`**🔇 Administrative Action:** Blocked user @${targetUser}. Messaging access restricted.`);
                });
            }
            return true;
        }
        if (command === "!tts") {
            const spokenText = parts.slice(1).join(" ").trim();
            if (spokenText === "") {
                postSystemMessage(`⚠️ Usage instruction error: Type **!tts your message here** to broadcast it aloud to everyone currently in this channel.`);
                return true;
            }
            if (spokenText.length > 300) {
                postSystemMessage(`⚠️ TTS messages are capped at 300 characters to keep broadcasts short.`);
                return true;
            }
            if (localMuteRegistry[currentUser.username.toLowerCase()]) {
                postSystemMessage(`⛔ @${currentUser.username} is muted and cannot broadcast TTS.`);
                return true;
            }

            const now = new Date();
            const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            // Post it as a normal chat message so there's a visible record...
            database.ref(`channels/${currentChannel}`).push({
                username: currentUser.username,
                avatarUrl: currentUser.avatarUrl,
                time: `Today at ${timeString}`,
                timestamp: Date.now(),
                text: `🔊 ${spokenText}`,
                ttsMessage: true,
                edited: false
            });

            // ...and push a broadcast event that every connected client speaks aloud.
            database.ref(`ttsBroadcast/${currentChannel}`).push({
                text: spokenText,
                username: currentUser.username,
                ts: Date.now()
            });

            return true;
        }

        if (command === "!slowmode") {
            const seconds = parseInt(parts[1], 10);
            if (parts[1] === "off") {
                database.ref(`serverMetadata/channelSettings/${currentChannel}/slowmodeSeconds`).remove().then(() => {
                    postSystemMessage(`🐢 Slowmode disabled in #${currentChannel}.`);
                });
                return true;
            }
            if (isNaN(seconds) || seconds < 0) {
                postSystemMessage(`⚠️ Usage: **!slowmode 10** (seconds) or **!slowmode off**.`);
                return true;
            }
            database.ref(`serverMetadata/channelSettings/${currentChannel}/slowmodeSeconds`).set(seconds).then(() => {
                postSystemMessage(seconds === 0
                    ? `🐢 Slowmode disabled in #${currentChannel}.`
                    : `🐢 Slowmode set to ${seconds}s in #${currentChannel}.`);
            });
            return true;
        }

        if (command === "!lock" || command === "!unlock") {
            const shouldLock = command === "!lock";
            database.ref(`serverMetadata/channelSettings/${currentChannel}/locked`).set(shouldLock).then(() => {
                postSystemMessage(shouldLock
                    ? `🔒 #${currentChannel} is now locked. Only admins can send messages.`
                    : `🔓 #${currentChannel} has been unlocked.`);
            });
            return true;
        }

        if (command === "!clearuser") {
            const targetUser = parts.slice(1).join(" ").replace("@", "").trim();
            if (targetUser === "") {
                postSystemMessage(`⚠️ Usage: **!clearuser @Username** to wipe their recent messages in this channel.`);
                return true;
            }
            const lowerTarget = targetUser.toLowerCase();
            database.ref(`channels/${currentChannel}`).limitToLast(200).once("value", (snapshot) => {
                let updates = {};
                let count = 0;
                snapshot.forEach(child => {
                    const val = child.val();
                    if (val.username && val.username.toLowerCase() === lowerTarget) {
                        updates[child.key] = null;
                        count++;
                    }
                });
                if (count === 0) {
                    postSystemMessage(`No recent messages found from @${targetUser} in this channel.`);
                    return;
                }
                database.ref(`channels/${currentChannel}`).update(updates).then(() => {
                    postSystemMessage(`🧹 Cleared ${count} message(s) from @${targetUser} in #${currentChannel}.`);
                });
            });
            return true;
        }

        if (command === "!announce") {
            const announcementText = parts.slice(1).join(" ").trim();
            if (announcementText === "") {
                postSystemMessage(`⚠️ Usage: **!announce Server maintenance at 8pm** to post a highlighted announcement.`);
                return true;
            }
            const now = new Date();
            const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            database.ref(`channels/${currentChannel}`).push({
                username: currentUser.username,
                avatarUrl: currentUser.avatarUrl,
                time: `Today at ${timeString}`,
                timestamp: Date.now(),
                text: announcementText,
                announcement: true,
                edited: false
            });
            return true;
        }

        if (command === "!help") {
            const isAdmin = ADMIN_USERNAMES.includes(currentUser.username.toLowerCase());
            let helpText = "**Available commands:**\n!tts <message> — read a message aloud to everyone in this channel";
            if (isAdmin) {
                helpText += "\n!purge <amount> — delete recent messages\n!mute @user — toggle mute for a user\n!clearuser @user — delete a user's recent messages here\n!slowmode <seconds|off> — rate-limit this channel\n!lock / !unlock — restrict this channel to admins only\n!announce <message> — post a highlighted announcement";
            }
            postSystemMessage(helpText);
            return true;
        }

        return false;
    }

    // --- Lock / Slowmode enforcement helpers ---
    function isChannelLockedForMe(channelKey) {
        const isLocked = channelSettingsCache[channelKey]?.locked === true;
        return isLocked && !ADMIN_USERNAMES.includes(currentUser.username.toLowerCase());
    }

    function getSlowmodeSecondsRemaining(channelKey) {
        const slowmodeSeconds = channelSettingsCache[channelKey]?.slowmodeSeconds || 0;
        if (slowmodeSeconds <= 0) return 0;
        if (ADMIN_USERNAMES.includes(currentUser.username.toLowerCase())) return 0; // admins bypass slowmode
        const lastSent = lastSentTimestampPerChannel[channelKey] || 0;
        const elapsed = (Date.now() - lastSent) / 1000;
        const remaining = Math.ceil(slowmodeSeconds - elapsed);
        return remaining > 0 ? remaining : 0;
    }

    function updateChatInputLockPlaceholder() {
        if (!chatInput) return;
        if (isChannelLockedForMe(currentChannel)) {
            chatInput.placeholder = `🔒 #${currentChannel} is locked`;
            chatInput.disabled = true;
        } else {
            chatInput.disabled = false;
            chatInput.placeholder = `Message #${currentChannel}`;
        }
    }

    function postSystemMessage(noticeText) {
        const now = new Date();
        const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        database.ref(`channels/${currentChannel}`).push({
            username: "🛡️ System Core",
            avatarUrl: "",
            time: `Today at ${timeString}`,
            timestamp: Date.now(),
            text: noticeText,
            systemNotice: true
        });
    }

    // --- 10. TEXT MESSAGE INPUT ---
    if (chatInput) {
        chatInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && chatInput.value.trim() !== "") {
                let rawInputText = chatInput.value.trim();

                const wasCommand = handleAdminCommands(rawInputText);
                if (wasCommand) {
                    chatInput.value = "";
                    return;
                }

                if (localMuteRegistry[currentUser.username.toLowerCase()]) {
                    alert("Mute lock detected. You are restricted from broadcasting to this server channel.");
                    chatInput.value = "";
                    return;
                }

                if (isChannelLockedForMe(currentChannel)) {
                    postSystemMessage(`🔒 #${currentChannel} is locked. Only admins can send messages here right now.`);
                    chatInput.value = "";
                    return;
                }

                const slowmodeRemaining = getSlowmodeSecondsRemaining(currentChannel);
                if (slowmodeRemaining > 0) {
                    postSystemMessage(`🐢 Slowmode is active here. Wait ${slowmodeRemaining}s before sending another message.`);
                    return;
                }

                let messageText = parseShortcodes(rawInputText);
                const now = new Date();
                const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                let outboundPayload = {
                    username: currentUser.username,
                    avatarUrl: currentUser.avatarUrl,
                    time: `Today at ${timeString}`,
                    timestamp: Date.now(),
                    text: messageText,
                    edited: false
                };

                if (activeReplyTargetId && replyTargetUsername && replyTargetSnippet) {
                    outboundPayload.replyTo = {
                        username: replyTargetUsername.textContent,
                        snippet: replyTargetSnippet.textContent.substring(0, 40)
                    };
                }

                database.ref(`channels/${currentChannel}`).push(outboundPayload);
                database.ref(`typing/${mySessionUid}`).remove();
                clearTimeout(typingTimeout);
                lastSentTimestampPerChannel[currentChannel] = Date.now();

                chatInput.value = "";
                activeReplyTargetId = null;
                if (replyPreviewBar) replyPreviewBar.style.display = "none";

                if (currentChannel === "ai-bot-test") triggerSmartBotResponse(messageText);
            }
        });
    }

    // --- 11. AI SIMULATOR ---
    function triggerSmartBotResponse(userPrompt) {
        setTimeout(() => {
            const now = new Date();
            const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const cleanPrompt = userPrompt.toLowerCase().trim();
            let aiReply = "";

            const mathExpression = cleanPrompt.replace(/[^0-9+\-*/().\s]/g, '');
            if (mathExpression && /^[\d\s+\-*/()]+$/.test(mathExpression)) {
                try {
                    const result = Function("\"use strict\"; return (" + mathExpression + ")")();
                    aiReply = `📊 Math analysis complete: **${userPrompt} = ${result}**`;
                } catch (e) {
                    aiReply = "I tried parsing that math equation, but the formatting seems off!";
                }
            } else if (cleanPrompt.includes("apple")) {
                aiReply = "🍎 Apples are typically **red**, **green**, or **yellow**! Green ones tend to be sour.";
            } else if (cleanPrompt.includes("hi") || cleanPrompt.includes("hello") || cleanPrompt.includes("yo")) {
                aiReply = `👋 Hello ${currentUser.username}! Ready to run queries. Ask me something or drop some math problems!`;
            } else if (cleanPrompt.includes("roblox")) {
                aiReply = "🎮 Roblox instance detected. Let me know what game loops you're script testing right now!";
            } else {
                aiReply = `🤖 I received your transmission: "${userPrompt}". My processing matrix is ready for structured data or math questions!`;
            }

            database.ref("channels/ai-bot-test").push({
                username: "🤖 Clyde-AI", avatarUrl: "", time: `Today at ${timeString}`, timestamp: Date.now(), text: aiReply, edited: false
            });
        }, 700);
    }

    // --- 12. TEXT HELPERS: escaping, mentions, links, previews ---
    function escapeHTML(str) {
        return str.replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
    }

    function linkifyAndMentionify(text) {
        let safe = escapeHTML(text);
        safe = safe.replace(/@([a-zA-Z0-9_\-]{2,32})/g, (match, name) => `<span class="mention">@${name}</span>`);
        safe = safe.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
            const cleanUrl = url.replace(/[.,!?)]+$/, "");
            return `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer">${cleanUrl}</a>`;
        });
        return safe;
    }

    function buildLinkPreviewHTML(text) {
        if (!text) return "";
        const urlMatch = text.match(/https?:\/\/[^\s<]+/);
        if (!urlMatch) return "";
        const url = urlMatch[0].replace(/[.,!?)]+$/, "");
        const safeUrl = escapeHTML(url);

        if (/\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(url)) {
            return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="link-preview-card">
                        <img src="${safeUrl}" loading="lazy">
                    </a>`;
        }

        const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,15})/);
        if (ytMatch) {
            const videoId = ytMatch[1];
            return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="link-preview-card">
                        <img src="https://img.youtube.com/vi/${videoId}/hqdefault.jpg" loading="lazy">
                        <div class="link-preview-label">▶ YouTube Video</div>
                    </a>`;
        }

        return "";
    }
});