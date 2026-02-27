import { createContext, useContext, useState } from "react";

const translations = {
  en: {
    // Common
    cityHospital: "City Hospital",
    logout: "Logout",
    live: "Live",
    liveUpdates: "Live data updates every second",
    loading: "Loading…",

    // Language names
    langEn: "English",
    langHi: "हिन्दी",
    langMr: "मराठी",

    // Public Dashboard
    hospitalLiveDashboard: "Hospital Live Dashboard",
    realTimeStatus: "Real-time status of OPD, beds, and emergency cases",
    availableBeds: "Available Beds",
    opdWaiting: "OPD Waiting",
    avgWaitTime: "Avg. Wait Time",
    emergencyCases: "Emergency Cases",
    generalPhysician: "GENERAL PHYSICIAN – LIVE OPD",
    orthopedicSpecialist: "ORTHOPEDIC SPECIALIST – LIVE OPD",
    min: "min",
    realTimeQueueStatus: "Real-time {type} queue status and consultation times.",
    doctorRunningLate: "Doctor running ~{n} min late — estimated times updated",
    minWait: "{n} min wait",
    lessThanOneMinWait: "< 1 min wait",
    delayMins: "+{n}m delay",
    onlineBooking: "Online booking",
    walkinOffline: "Walk-in / Offline",
    bookAppointment: "Book Appointment",
    bookAppointmentDesc: "Login or sign up to book your OPD appointment. Online slots are fixed and guaranteed.",
    opdTiming: "OPD Timing: 10:00 AM – 3:30 PM",
    needUrgentHelp: "Need Urgent Help?",
    urgentHelpDesc: "Talk to our AI-powered helpline to explain your situation. Helps us prioritize emergency cases faster.",
    callHelpline: "Call Helpline",
    comingSoon: "Feature coming soon",
    footer: "City Hospital • OPD Management System • Demo Build 2026",

    // Services Section
    ourServices: "Our Services",
    opdConsultation: "OPD Consultation",
    opdConsultationDesc: "Schedule a visit",
    emergencyCare: "Emergency Care",
    emergencyCareDesc: "Immediate Attention",
    healthCheckup: "Health Checkup",
    healthCheckupDesc: "Full Body Tests",

    // Why Choose Us
    whyChooseUs: "Why Choose Us?",
    trustedDoctors: "Trusted Doctors",
    trustedDoctorsDesc: "Experienced and verified medical professionals",
    quickAppointments: "Quick Appointments",
    quickAppointmentsDesc: "Minimal waiting with efficient queue management",
    digitalPrescription: "Digital Prescription",
    digitalPrescriptionDesc: "Access your prescriptions anytime, anywhere",

    // Patient Dashboard
    welcomePatient: "Welcome",
    realTimeHealthStatus: "Your real-time health status",
    currentAppointment: "Current Appointment",
    noActiveAppointment: "No active appointment right now.",
    followUpScheduled: "Follow-up Scheduled",
    date: "Date",
    timeSlot: "Time Slot",
    followUpNote: "Scheduled by your doctor. No rebooking required.",
    appointmentHistory: "Appointment History",
    recentPrescription: "Recent Prescription",
    noPrescriptions: "No prescriptions yet.",
    diagnosis: "Diagnosis",
    recently: "Recently",
    medicinesPrescribed: "medicine(s) prescribed",
    viewFullPrescription: "View Full Prescription",
    allPrescriptions: "All Prescriptions",
    aiHelpline: "AI Helpline",
    ai247: "24/7 AI assistance for health queries",
    deliveredOnline: "Delivered online by your doctor",
    online: "Online",
    offline: "Offline",
    emergency: "EMERGENCY",
    waiting: "Waiting",
    inConsultation: "In Consultation",
    completed: "Completed",
    admitted: "Admitted",
    scheduled: "Scheduled",
    symptoms: "Symptoms",
    walkin: "Walk-in",

      // Wait Time
      estWaitTime: "Your Est. Wait Time",
      approxMins: "Approx. {n} minutes",
      waitUpdatingSoon: "Waiting time will be updated shortly",
      waitDisclaimer: "Actual waiting time may vary due to emergencies",
      waitBasedOn: "Estimated based on recent consultations",
      basedOnSamples: "Based on last {n} consultation(s)",
      queuePosition: "Queue Position",
      yourPosition: "You are #{n} in queue",

      // Profile Panel
      myProfile: "My Profile",
      fullName: "Full Name",
      age: "Age",
      gender: "Gender",
      phone: "Phone",
      address: "Address",
      addressPlaceholder: "Home address (optional)",
      saveChanges: "Save Changes",
      saving: "Saving…",
      saved: "✓ Saved!",
      loadingProfile: "Loading profile…",
      selectGender: "Select",
      male: "Male",
      female: "Female",
      other: "Other",

      // Follow-up Actions
      confirm: "Confirm",
      cancel: "Cancel",
      reschedule: "Reschedule",
      upcomingAppointment: "Upcoming Appointment",
      followUpWith: "You have a follow-up appointment with Dr. {doctor} on {date} at {slot}.",
      confirmed: "Confirmed",
      cancelled: "Cancelled",
      save: "Save",
    },

    hi: {
    // Common
    cityHospital: "सिटी हॉस्पिटल",
    logout: "लॉग आउट",
    live: "लाइव",
    liveUpdates: "लाइव डेटा हर सेकंड अपडेट होता है",
    loading: "लोड हो रहा है…",

    // Language names
    langEn: "English",
    langHi: "हिन्दी",
    langMr: "मराठी",

    // Public Dashboard
    hospitalLiveDashboard: "हॉस्पिटल लाइव डैशबोर्ड",
    realTimeStatus: "OPD, बेड और आपातकालीन मामलों की रियल-टाइम स्थिति",
    availableBeds: "उपलब्ध बेड",
    opdWaiting: "OPD प्रतीक्षा",
    avgWaitTime: "औसत प्रतीक्षा समय",
    emergencyCases: "आपातकालीन मामले",
    generalPhysician: "सामान्य चिकित्सक - लाइव OPD",
    orthopedicSpecialist: "अस्थि रोग विशेषज्ञ - लाइव OPD",
    min: "मिनट",
    realTimeQueueStatus: "रियल-टाइम {type} कतार स्थिति और परामर्श समय।",
    doctorRunningLate: "डॉक्टर ~{n} मिनट की देरी से चल रहे हैं - अनुमानित समय अपडेट किया गया",
    minWait: "{n} मिनट प्रतीक्षा",
    lessThanOneMinWait: "< 1 मिनट प्रतीक्षा",
    delayMins: "+{n}m की देरी",
    onlineBooking: "ऑनलाइन बुकिंग",
    walkinOffline: "वॉक-इन / ऑफलाइन",
    bookAppointment: "अपॉइंटमेंट बुक करें",
    bookAppointmentDesc: "OPD अपॉइंटमेंट बुक करने के लिए लॉगिन करें या साइन अप करें। ऑनलाइन स्लॉट निश्चित और गारंटीकृत हैं।",
    opdTiming: "OPD समय: सुबह 10:00 – दोपहर 3:30",
    needUrgentHelp: "तत्काल सहायता चाहिए?",
    urgentHelpDesc: "अपनी स्थिति बताने के लिए हमारी AI हेल्पलाइन से बात करें। आपातकालीन मामलों को जल्दी प्राथमिकता देने में मदद करता है।",
    callHelpline: "हेल्पलाइन कॉल करें",
    comingSoon: "फीचर जल्द आ रहा है",
    footer: "सिटी हॉस्पिटल • OPD प्रबंधन प्रणाली • डेमो बिल्ड 2026",

    // Services Section
    ourServices: "हमारी सेवाएं",
    opdConsultation: "OPD परामर्श",
    opdConsultationDesc: "विज़िट शेड्यूल करें",
    emergencyCare: "आपातकालीन देखभाल",
    emergencyCareDesc: "तत्काल ध्यान",
    healthCheckup: "स्वास्थ्य जांच",
    healthCheckupDesc: "पूर्ण शरीर परीक्षण",

    // Why Choose Us
    whyChooseUs: "हमें क्यों चुनें?",
    trustedDoctors: "विश्वसनीय डॉक्टर",
    trustedDoctorsDesc: "अनुभवी और सत्यापित चिकित्सा पेशेवर",
    quickAppointments: "त्वरित अपॉइंटमेंट",
    quickAppointmentsDesc: "कुशल कतार प्रबंधन के साथ न्यूनतम प्रतीक्षा",
    digitalPrescription: "डिजिटल प्रिस्क्रिप्शन",
    digitalPrescriptionDesc: "कभी भी, कहीं भी अपना प्रिस्क्रिप्शन देखें",

    // Patient Dashboard
    welcomePatient: "स्वागत है",
    realTimeHealthStatus: "आपकी रियल-टाइम स्वास्थ्य स्थिति",
    currentAppointment: "वर्तमान अपॉइंटमेंट",
    noActiveAppointment: "अभी कोई सक्रिय अपॉइंटमेंट नहीं है।",
    followUpScheduled: "फॉलो-अप निर्धारित",
    date: "तारीख",
    timeSlot: "समय स्लॉट",
    followUpNote: "आपके डॉक्टर द्वारा निर्धारित। दोबारा बुकिंग की आवश्यकता नहीं।",
    appointmentHistory: "अपॉइंटमेंट इतिहास",
    recentPrescription: "हालिया प्रिस्क्रिप्शन",
    noPrescriptions: "अभी तक कोई प्रिस्क्रिप्शन नहीं।",
    diagnosis: "निदान",
    recently: "हाल ही में",
    medicinesPrescribed: "दवा(एं) दी गई",
    viewFullPrescription: "पूरा प्रिस्क्रिप्शन देखें",
    allPrescriptions: "सभी प्रिस्क्रिप्शन",
    aiHelpline: "AI हेल्पलाइन",
    ai247: "स्वास्थ्य प्रश्नों के लिए 24/7 AI सहायता",
    deliveredOnline: "आपके डॉक्टर द्वारा ऑनलाइन दिया गया",
    online: "ऑनलाइन",
    offline: "ऑफलाइन",
    emergency: "आपातकाल",
    waiting: "प्रतीक्षारत",
    inConsultation: "परामर्श में",
    completed: "पूर्ण",
    admitted: "भर्ती",
    scheduled: "निर्धारित",
    symptoms: "लक्षण",
    walkin: "वॉक-इन",

      // Wait Time
      estWaitTime: "आपका अनुमानित प्रतीक्षा समय",
      approxMins: "लगभग {n} मिनट",
      waitUpdatingSoon: "प्रतीक्षा समय जल्द अपडेट होगा",
      waitDisclaimer: "वास्तविक प्रतीक्षा समय चिकित्सा प्राथमिकता के आधार पर भिन्न हो सकता है",
      waitBasedOn: "हालिया परामर्शों के आधार पर अनुमानित",
      basedOnSamples: "पिछले {n} परामर्श(ओं) के आधार पर",
      queuePosition: "कतार की स्थिति",
      yourPosition: "आप कतार में #{n} पर हैं",

      // Profile Panel
      myProfile: "मेरी प्रोफ़ाइल",
    fullName: "पूरा नाम",
    age: "आयु",
    gender: "लिंग",
    phone: "फ़ोन",
    address: "पता",
    addressPlaceholder: "घर का पता (वैकल्पिक)",
    saveChanges: "बदलाव सहेजें",
    saving: "सहेजा जा रहा है…",
    saved: "✓ सहेजा गया!",
    loadingProfile: "प्रोफ़ाइल लोड हो रही है…",
    selectGender: "चुनें",
    male: "पुरुष",
    female: "महिला",
    other: "अन्य",
  },

  mr: {
    // Common
    cityHospital: "सिटी हॉस्पिटल",
    logout: "लॉग आउट",
    live: "लाइव",
    liveUpdates: "लाइव डेटा दर सेकंदाला अपडेट होतो",
    loading: "लोड होत आहे…",

    // Language names
    langEn: "English",
    langHi: "हिन्दी",
    langMr: "मराठी",

    // Public Dashboard
    hospitalLiveDashboard: "हॉस्पिटल लाइव डॅशबोर्ड",
    realTimeStatus: "OPD, बेड आणि आपत्कालीन प्रकरणांची रिअल-टाइम स्थिती",
    availableBeds: "उपलब्ध बेड",
    opdWaiting: "OPD प्रतीक्षा",
    avgWaitTime: "सरासरी प्रतीक्षा वेळ",
    emergencyCases: "आपत्कालीन प्रकरणे",
    generalPhysician: "सामान्य चिकित्सक - लाइव OPD",
    orthopedicSpecialist: "अस्थिरोग तज्ज्ञ - लाइव OPD",
    min: "मिनिट",
    realTimeQueueStatus: "रिअल-टाइम {type} रांग स्थिती आणि सल्लामसलत वेळ.",
    doctorRunningLate: "डॉक्टर ~{n} मिनिटे उशिरा चालले आहेत - अंदाजे वेळ अपडेट केली",
    minWait: "{n} मिनिट प्रतीक्षा",
    lessThanOneMinWait: "< 1 मिनिट प्रतीक्षा",
    delayMins: "+{n}m उशीर",
    onlineBooking: "ऑनलाइन बुकिंग",
    walkinOffline: "वॉक-इन / ऑफलाइन",
    bookAppointment: "अपॉइंटमेंट बुक करा",
    bookAppointmentDesc: "OPD अपॉइंटमेंट बुक करण्यासाठी लॉगिन करा किंवा साइन अप करा. ऑनलाइन स्लॉट निश्चित आणि हमी दिलेले आहेत.",
    opdTiming: "OPD वेळ: सकाळी 10:00 – दुपारी 3:30",
    needUrgentHelp: "तातडीची मदत हवी आहे?",
    urgentHelpDesc: "आपली परिस्थिती सांगण्यासाठी आमच्या AI हेल्पलाइनशी बोला. आपत्कालीन प्रकरणांना जलद प्राधान्य देण्यास मदत करते.",
    callHelpline: "हेल्पलाइन कॉल करा",
    comingSoon: "वैशिष्ट्य लवकरच येत आहे",
    footer: "सिटी हॉस्पिटल • OPD व्यवस्थापन प्रणाली • डेमो बिल्ड 2026",

    // Services Section
    ourServices: "आमच्या सेवा",
    opdConsultation: "OPD सल्लामसलत",
    opdConsultationDesc: "भेट शेड्यूल करा",
    emergencyCare: "आपत्कालीन काळजी",
    emergencyCareDesc: "तात्काळ लक्ष",
    healthCheckup: "आरोग्य तपासणी",
    healthCheckupDesc: "संपूर्ण शरीर चाचण्या",

    // Why Choose Us
    whyChooseUs: "आम्हाला का निवडावे?",
    trustedDoctors: "विश्वासू डॉक्टर",
    trustedDoctorsDesc: "अनुभवी आणि सत्यापित वैद्यकीय व्यावसायिक",
    quickAppointments: "जलद अपॉइंटमेंट",
    quickAppointmentsDesc: "कार्यक्षम रांग व्यवस्थापनासह किमान प्रतीक्षा",
    digitalPrescription: "डिजिटल प्रिस्क्रिप्शन",
    digitalPrescriptionDesc: "कधीही, कुठेही आपले प्रिस्क्रिप्शन ऍक्सेस करा",

    // Patient Dashboard
    welcomePatient: "स्वागत आहे",
    realTimeHealthStatus: "आपली रिअल-टाइम आरोग्य स्थिती",
    currentAppointment: "सध्याची अपॉइंटमेंट",
    noActiveAppointment: "आत्ता कोणतीही सक्रिय अपॉइंटमेंट नाही.",
    followUpScheduled: "फॉलो-अप निर्धारित",
    date: "तारीख",
    timeSlot: "वेळ स्लॉट",
    followUpNote: "आपल्या डॉक्टरांनी निर्धारित केलेले. पुन्हा बुकिंगची आवश्यकता नाही.",
    appointmentHistory: "अपॉइंटमेंट इतिहास",
    recentPrescription: "अलीकडील प्रिस्क्रिप्शन",
    noPrescriptions: "अद्याप कोणतेही प्रिस्क्रिप्शन नाही.",
    diagnosis: "निदान",
    recently: "अलीकडेच",
    medicinesPrescribed: "औषध(े) दिलेली",
    viewFullPrescription: "संपूर्ण प्रिस्क्रिप्शन पाहा",
    allPrescriptions: "सर्व प्रिस्क्रिप्शन",
    aiHelpline: "AI हेल्पलाइन",
    ai247: "आरोग्य प्रश्नांसाठी 24/7 AI सहाय्य",
    deliveredOnline: "आपल्या डॉक्टरांनी ऑनलाइन दिलेले",
    online: "ऑनलाइन",
    offline: "ऑफलाइन",
    emergency: "आपत्काल",
    waiting: "प्रतीक्षारत",
    inConsultation: "सल्लामसलत मध्ये",
    completed: "पूर्ण",
    admitted: "दाखल",
    scheduled: "निर्धारित",
    symptoms: "लक्षणे",
    walkin: "वॉक-इन",

      // Wait Time
      estWaitTime: "आपला अनुमानित प्रतीक्षा वेळ",
      approxMins: "अंदाजे {n} मिनिटे",
      waitUpdatingSoon: "प्रतीक्षा वेळ लवकरच अपडेट होईल",
      waitDisclaimer: "वैद्यकीय प्राथमिकतेनुसार प्रत्यक्ष प्रतीक्षा वेळ बदलू शकतो",
      waitBasedOn: "अलीकडील सल्लामसलतींवर आधारित अंदाज",
      basedOnSamples: "शेवटच्या {n} सल्लामसलत(ींवर) आधारित",
      queuePosition: "रांगेतील स्थान",
      yourPosition: "आपण रांगेत #{n} व्या स्थानावर आहात",

      // Profile Panel
      myProfile: "माझी प्रोफाइल",
    fullName: "पूर्ण नाव",
    age: "वय",
    gender: "लिंग",
    phone: "फोन",
    address: "पत्ता",
    addressPlaceholder: "घरचा पत्ता (पर्यायी)",
    saveChanges: "बदल जतन करा",
    saving: "जतन होत आहे…",
    saved: "✓ जतन केले!",
    loadingProfile: "प्रोफाइल लोड होत आहे…",
    selectGender: "निवडा",
    male: "पुरुष",
    female: "स्त्री",
    other: "इतर",
  },
};

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(
    () => localStorage.getItem("hms_lang") || "en"
  );

  function setLang(code) {
    localStorage.setItem("hms_lang", code);
    setLangState(code);
  }

  const t = translations[lang] || translations.en;

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang() {
  return useContext(LanguageContext);
}
