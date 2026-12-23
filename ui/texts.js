.pragma library

const en = {
    title: "Assistant", greek: "Pythia", question: "Who answers you?",
    here: "This PC", hereMore: "Everything stays here. Works without Internet.",
    mistral: "Mistral", mistralMore: "Your messages go to Mistral, a French company, with your own key.",
    looking: "Looking for a model…", noModel: "No model on this PC", noModelMore: "Install Ollama and a model, then try again.",
    retry: "Try again", back: "Back", key: "Your Mistral key", keyMore: "Forgotten as soon as this window closes.", start: "Start",
    hello: "What do you want to know?", write: "Your message", send: "Send", stop: "Stop", fresh: "New conversation", copy: "Copy", copied: "Copied",
    staysHere: "Stays on this PC", goesOut: "Sent to Mistral", careful: "It can be wrong.",
};
const fr = {
    title: "Assistant", greek: "Pythie", question: "Qui vous répond ?",
    here: "Ce PC", hereMore: "Tout reste ici. Marche sans Internet.",
    mistral: "Mistral", mistralMore: "Vos messages vont chez Mistral, une entreprise française, avec votre clé.",
    looking: "Recherche d'un modèle…", noModel: "Aucun modèle sur ce PC", noModelMore: "Installez Ollama et un modèle, puis réessayez.",
    retry: "Réessayer", back: "Retour", key: "Votre clé Mistral", keyMore: "Oubliée dès que cette fenêtre se ferme.", start: "Commencer",
    hello: "Que voulez-vous savoir ?", write: "Votre message", send: "Envoyer", stop: "Arrêter", fresh: "Nouvelle conversation", copy: "Copier", copied: "Copié",
    staysHere: "Reste sur ce PC", goesOut: "Envoyé à Mistral", careful: "Il peut se tromper.",
};

function forLanguage(name) {
    return name.startsWith("fr") ? fr : en;
}
