import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import DionysOS
import "engine.js" as Engine
import "texts.js" as Texts

// Nothing is contacted before the person chooses who answers. The key and the conversation live in this window only.
ApplicationWindow {
    id: window

    readonly property var t: Texts.forLanguage(Qt.locale().name)
    property string page: "choice" // choice, model, key, talk
    property string provider
    property string model
    property string key
    property string error
    property bool looking: false
    property var request: null

    title: t.title
    width: 480
    height: 720
    minimumWidth: 380
    minimumHeight: 480
    color: Theme.ground
    font.family: Theme.font
    visible: true

    function say(problem) {
        error = Engine.errorMessage(problem, Qt.locale().name);
    }
    function stop() {
        const running = request;
        request = null; // its last events are then ignored
        running?.abort();
    }
    function restart() {
        stop();
        messages.clear();
        error = "";
    }
    function choose(who) {
        restart();
        provider = who;
        if (who === "ollama") {
            page = "model";
            findModel();
        } else {
            page = "key";
            keyField.forceActiveFocus();
        }
    }
    function open(wanted, events) {
        const http = new XMLHttpRequest();
        request = http;
        http.onreadystatechange = () => {
            if (window.request === http) {
                events(http);
            }
        };
        http.open(wanted.method, wanted.url);
        for (const name in wanted.headers) {
            http.setRequestHeader(name, wanted.headers[name]);
        }
        http.send(wanted.body);
    }
    function findModel() {
        looking = true;
        open(Engine.buildTagsRequest(), http => {
            if (http.readyState !== XMLHttpRequest.DONE) {
                return;
            }
            request = null;
            looking = false;
            const models = http.status === 200 ? Engine.parseOllamaTags(http.responseText).models : [];
            if (models.length) {
                model = models[0];
                page = "talk";
                field.forceActiveFocus();
            }
        });
    }
    function send() {
        const text = field.text.trim();
        if (!text || request) {
            return;
        }
        error = "";
        field.clear();
        messages.append({ role: "user", content: text });
        const history = [];
        for (let i = 0; i < messages.count; i++) {
            history.push({ role: messages.get(i).role, content: messages.get(i).content });
        }
        messages.append({ role: "assistant", content: "" });
        const row = messages.count - 1;
        const parser = Engine.createStreamParser(provider);
        let read = 0;
        const add = part => {
            if (part.text) {
                messages.setProperty(row, "content", messages.get(row).content + part.text);
            }
            if (part.error) {
                say(part.error);
                stop();
            }
        };
        open(Engine.buildChatRequest({ provider: provider, model: model, apiKey: key, messages: history }), http => {
            const good = http.status >= 200 && http.status < 300;
            if (good && http.readyState >= XMLHttpRequest.LOADING) {
                const fresh = http.responseText.slice(read);
                read = http.responseText.length;
                add(parser.push(fresh));
            }
            if (http.readyState === XMLHttpRequest.DONE && request === http) {
                request = null;
                if (good) {
                    add(parser.finish());
                } else {
                    say({ status: http.status });
                }
            }
            if (!request && !messages.get(row).content) {
                messages.remove(row);
            }
        });
    }

    ListModel { id: messages }
    TextEdit { id: clipboard; visible: false }

    component Words: Text {
        color: Theme.text
        font { family: Theme.font; pixelSize: 17 }
        wrapMode: Text.WordWrap
    }
    component Choice: Button {
        id: choice
        property string more
        property string symbol
        Layout.fillWidth: true
        implicitHeight: 96
        Accessible.description: more
        contentItem: Item {
            Words { x: 22; y: 18; text: choice.text; font { pixelSize: 21; weight: Font.Bold } }
            Words { x: 22; y: 48; width: parent.width - 44; text: choice.more; color: Theme.dim; font.pixelSize: 16; elide: Text.ElideRight; maximumLineCount: 2; lineHeight: 0.9 }
        }
    }

    ColumnLayout {
        anchors { fill: parent; margins: 32 }
        visible: window.page !== "talk"
        spacing: 14

        Item { Layout.fillHeight: true }
        Kirigami.Icon { Layout.alignment: Qt.AlignHCenter; implicitWidth: 96; implicitHeight: 96; source: "dionysos-pythia" }
        Words {
            Layout.fillWidth: true
            Layout.bottomMargin: 10
            horizontalAlignment: Text.AlignHCenter
            font { pixelSize: 28; weight: Font.Bold }
            text: window.page === "choice" ? window.t.question : window.page === "key" ? window.t.key : window.looking ? window.t.looking : window.t.noModel
        }
        Choice { visible: window.page === "choice"; text: window.t.here; more: window.t.hereMore; onClicked: window.choose("ollama") }
        Choice { visible: window.page === "choice"; text: window.t.mistral; more: window.t.mistralMore; onClicked: window.choose("mistral") }
        TextField {
            id: keyField
            Layout.fillWidth: true
            visible: window.page === "key"
            echoMode: TextInput.Password
            inputMethodHints: Qt.ImhSensitiveData | Qt.ImhNoPredictiveText
            placeholderText: window.t.key
            onAccepted: begin.click()
        }
        Words {
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            color: Theme.dim
            visible: window.page !== "choice" && !window.looking
            text: window.page === "key" ? window.t.keyMore : window.t.noModelMore
        }
        RowLayout {
            Layout.alignment: Qt.AlignHCenter
            Layout.topMargin: 10
            visible: window.page !== "choice"
            spacing: 12
            Button { text: window.t.back; onClicked: { window.restart(); keyField.clear(); window.page = "choice"; } }
            Button {
                id: begin
                visible: !window.looking
                highlighted: true
                enabled: window.page === "model" || keyField.text.trim() !== ""
                text: window.page === "key" ? window.t.start : window.t.retry
                onClicked: {
                    if (window.page === "model") {
                        window.findModel();
                    } else {
                        window.key = keyField.text.trim();
                        keyField.clear();
                        window.page = "talk";
                        field.forceActiveFocus();
                    }
                }
            }
        }
        Item { Layout.fillHeight: true }
    }

    ColumnLayout {
        anchors { fill: parent; margins: 16 }
        visible: window.page === "talk"
        spacing: 10

        RowLayout {
            Quiet { text: window.t.back; onClicked: { window.restart(); window.key = ""; window.page = "choice"; } }
            Item { Layout.fillWidth: true }
            Quiet { visible: messages.count > 0; text: window.t.fresh; onClicked: { window.restart(); field.forceActiveFocus(); } }
        }
        ListView {
            id: list
            Layout.fillWidth: true
            Layout.fillHeight: true
            model: messages
            spacing: 12
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            // Follows the answer, unless the person went back up to read.
            property bool following: true
            onMovementEnded: following = atYEnd
            onContentHeightChanged: if (following) { positionViewAtEnd(); }
            onCountChanged: following = true

            Words { anchors.centerIn: parent; visible: messages.count === 0; text: window.t.hello; font { pixelSize: 24; weight: Font.Bold } }
            delegate: Item {
                id: message
                required property string role
                required property string content
                readonly property bool mine: role === "user"
                width: list.width
                height: bubble.height
                Rectangle {
                    id: bubble
                    x: message.mine ? parent.width - width : 0
                    width: Math.min(words.implicitWidth, message.width * 0.86)
                    height: words.height + (copy.visible ? 30 : 0)
                    radius: 14
                    color: message.mine ? Theme.accent : Theme.field
                    TextEdit {
                        id: words
                        width: parent.width
                        padding: 13
                        readOnly: true
                        selectByMouse: true
                        wrapMode: TextEdit.Wrap
                        textFormat: message.mine ? TextEdit.PlainText : TextEdit.RichText
                        text: message.mine ? message.content : Engine.renderSafeMarkdown(message.content) || "…"
                        color: message.mine ? Theme.overAccent : Theme.text
                        selectionColor: message.mine ? Theme.text : Theme.accent
                        font { family: Theme.font; pixelSize: 17 }
                    }
                    Quiet {
                        id: copy
                        anchors { left: parent.left; leftMargin: 6; bottom: parent.bottom; bottomMargin: 4 }
                        visible: !message.mine && message.content !== ""
                        text: done.running ? window.t.copied : window.t.copy
                        scale: 0.85
                        transformOrigin: Item.Left
                        onClicked: { clipboard.text = message.content; clipboard.selectAll(); clipboard.copy(); clipboard.clear(); done.restart(); }
                        Timer { id: done; interval: 1500 }
                    }
                }
            }
        }
        Words { Layout.fillWidth: true; visible: window.error !== ""; text: window.error; color: Theme.alert }
        RowLayout {
            spacing: 10
            Rectangle {
                Layout.fillWidth: true
                implicitHeight: Math.min(field.implicitHeight, 140)
                radius: 12
                color: Theme.field
                border { width: field.activeFocus ? 2 : 1; color: field.activeFocus ? Theme.accent : Theme.raised }
                ScrollView {
                    anchors.fill: parent
                    TextArea {
                        id: field
                        padding: 13
                        wrapMode: TextArea.Wrap
                        background: null
                        color: Theme.text
                        placeholderText: window.t.write
                        placeholderTextColor: Theme.dim
                        font { family: Theme.font; pixelSize: 17 }
                        Keys.onPressed: event => {
                            if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter) && !(event.modifiers & Qt.ShiftModifier)) {
                                event.accepted = true;
                                window.send();
                            }
                        }
                    }
                }
            }
            Button {
                Layout.alignment: Qt.AlignBottom
                highlighted: true
                enabled: window.request !== null || field.text.trim() !== ""
                text: window.request ? window.t.stop : window.t.send
                onClicked: window.request ? window.stop() : window.send()
            }
        }
        Words {
            Layout.alignment: Qt.AlignHCenter
            color: Theme.dim
            font.pixelSize: 15
            text: (window.provider === "ollama" ? window.t.staysHere + " (" + window.model + ")" : window.t.goesOut) + ". " + window.t.careful
        }
    }
    Shortcut { sequences: [StandardKey.Close]; onActivated: window.close() }
}
