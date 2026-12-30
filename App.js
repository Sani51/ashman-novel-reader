import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, Image, Keyboard, PanResponder, SafeAreaView, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import Pdf from "react-native-pdf";
import RNBlobUtil from "react-native-blob-util";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { supabase } from "./supabase";

const ADMIN_ID = "3d127987-ac50-4d49-9df8-fe8e52f1c67c";
const BUCKET = "novel-files";
const REDIRECT_URL = "ashmannovellibrary://auth/callback";

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [introVisible, setIntroVisible] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isRegister, setIsRegister] = useState(false);
  const [books, setBooks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [readerUrl, setReaderUrl] = useState("");
  const [readerText, setReaderText] = useState("");
  const [readerPage, setReaderPage] = useState(0);
  const [readerTheme, setReaderTheme] = useState("light");
  const [readerFontSize, setReaderFontSize] = useState(22);
  const [pdfScale, setPdfScale] = useState(1);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const readerColors = {
    light: { background: "#ffffff", text: "#202820", border: "#e5eae6", button: "#f0f3f1" },
    dark: { background: "#111111", text: "#f4f4f4", border: "#444444", button: "#292929" },
    grey: { background: "#d9d9d9", text: "#222222", border: "#b8b8b8", button: "#c8c8c8" }
  }[readerTheme];
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [paid, setPaid] = useState(false);
  const [bookFile, setBookFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);
  const [bulkFiles, setBulkFiles] = useState([]);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [manuscript, setManuscript] = useState("");
  const [speechLang, setSpeechLang] = useState("ha-NG");
  const [isDictating, setIsDictating] = useState(false);

  const isAdmin = session?.user?.id === ADMIN_ID;
  const textPages = useMemo(() => {
    if (!readerText) return [];
    const usableWidth = Math.max(240, screenWidth - 44);
    const usableHeight = Math.max(260, screenHeight - 210);
    const charsPerLine = Math.max(24, Math.floor(usableWidth / (readerFontSize * 0.56)));
    const linesPerPage = Math.max(8, Math.floor(usableHeight / (readerFontSize * 1.65)));
    const maxChars = charsPerLine * linesPerPage;
    const words = readerText.split(/\s+/).filter(Boolean);
    const pages = [];
    let page = "";
    for (const word of words) {
      const candidate = page ? page + " " + word : word;
      if (candidate.length > maxChars && page) {
        pages.push(page);
        page = word;
      } else {
        page = candidate;
      }
    }
    if (page) pages.push(page);
    return pages;
  }, [readerText, readerFontSize, screenWidth, screenHeight]);
  const textSwipeResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dx < -45) {
        setReaderPage(page => Math.min(Math.max(textPages.length - 1, 0), page + 1));
      } else if (gesture.dx > 45) {
        setReaderPage(page => Math.max(0, page - 1));
      }
    }
  }), [textPages.length]);

  useEffect(() => {
    const introTimer = setTimeout(() => setIntroVisible(false), 10000);
    return () => clearTimeout(introTimer);
  }, []);

  useEffect(() => {
    const resultSub = ExpoSpeechRecognitionModule.addListener("result", event => {
      const phrase = event.results?.[0]?.transcript || "";
      if (phrase && event.isFinal) {
        setManuscript(current => current ? current.trimEnd() + " " + phrase : phrase);
      }
    });
    const startSub = ExpoSpeechRecognitionModule.addListener("start", () => setIsDictating(true));
    const endSub = ExpoSpeechRecognitionModule.addListener("end", () => setIsDictating(false));
    const errorSub = ExpoSpeechRecognitionModule.addListener("error", event => {
      setIsDictating(false);
      Alert.alert("Voice typing", event.message || event.error || "Ba a iya gane muryar ba.");
    });
    return () => { resultSub.remove(); startSub.remove(); endSub.remove(); errorSub.remove(); };
  }, []);

  async function startDictation() {
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Permission", "Ka ba app izinin amfani da microphone da speech recognition.");
        return;
      }
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        Alert.alert("Ba a samu ba", "Speech recognition bai samuwa a wayarka yanzu.");
        return;
      }
      ExpoSpeechRecognitionModule.start({
        lang: speechLang, interimResults: true, continuous: true, addsPunctuation: true
      });
    } catch (e) {
      setIsDictating(false);
      Alert.alert("Voice typing", e?.message || "An samu matsala wajen kunna microphone.");
    }
  }

  function stopDictation() {
    ExpoSpeechRecognitionModule.stop();
    setIsDictating(false);
  }

  useEffect(() => {
    let mounted = true;
    async function restoreSession() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (mounted) setSession(data?.session || null);
      } catch (e) {
        Alert.alert("Login error", e?.message || "Could not restore session.");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    restoreSession();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (mounted) setSession(next);
    });
    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session) loadBooks();
    else setBooks([]);
  }, [session]);

  async function loadBooks() {
    const cacheKey = `ashman-library-books-${session?.user?.id || "guest"}`;
    try {
      const { data, error } = await supabase.from("books").select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const freshBooks = data || [];
      setBooks(freshBooks);
      await AsyncStorage.setItem(cacheKey, JSON.stringify(freshBooks));
      return freshBooks;
    } catch (e) {
      try {
        const saved = await AsyncStorage.getItem(cacheKey);
        if (saved) {
          const offlineBooks = JSON.parse(saved);
          setBooks(Array.isArray(offlineBooks) ? offlineBooks : []);
          return offlineBooks;
        }
      } catch (_) {}
      Alert.alert("Library unavailable", "Ba a samu internet ba, kuma babu jerin littattafan da aka ajiye a wannan wayar tukuna.");
      return [];
    }
  }

  async function authenticate() {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      Alert.alert("Missing details", "Enter your email and password.");
      return;
    }
    setBusy(true);
    try {
      if (isRegister) {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail, password,
          options: { emailRedirectTo: REDIRECT_URL }
        });
        if (error) throw error;
        Alert.alert(
          data?.session ? "Welcome" : "Check your email",
          data?.session ? "Your account has been created." :
            "Open the verification link sent to your email, then return and log in."
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail, password
        });
        if (error) throw error;
      }
    } catch (e) {
      Alert.alert("Authentication", e?.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      closeReader();
    } catch (e) {
      Alert.alert("Logout error", e?.message || "Could not log out.");
    }
  }

  async function chooseBook() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "text/plain", "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
        copyToCacheDirectory: true, multiple: false
      });
      if (!result.canceled && result.assets?.length) setBookFile(result.assets[0]);
    } catch (e) {
      Alert.alert("File error", e?.message || "Could not choose file.");
    }
  }

  async function chooseBulkBooks() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "text/plain", "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
        copyToCacheDirectory: true, multiple: true
      });
      if (!result.canceled && result.assets?.length) {
        const valid = result.assets.filter(asset =>
          ["pdf", "txt", "doc", "docx"].includes(getExtension(asset))
        );
        const rejected = result.assets.length - valid.length;
        setBulkFiles(valid);
        if (rejected) Alert.alert("Some files skipped", `${rejected} unsupported file(s) were not selected. Choose PDF, TXT, DOC or DOCX files.`);
      }
    } catch (e) {
      Alert.alert("File selection failed", e?.message || "Could not select files.");
    }
  }

  async function uploadBulkBooks() {
    if (!isAdmin) {
      Alert.alert("Not allowed", "Only the administrator can upload books.");
      return;
    }
    if (!bulkFiles.length) {
      Alert.alert("Select books", "Choose one or more PDF, TXT, DOC or DOCX files first.");
      return;
    }
    if (paid && (!price.trim() || !Number.isFinite(Number(price)) || Number(price) <= 0)) {
      Alert.alert("Price required", "Enter a valid price for the books.");
      return;
    }
    Keyboard.dismiss();
    setBusy(true);
    const total = bulkFiles.length;
    let done = 0;
    let failed = 0;
    setBulkProgress({ done: 0, total, failed: 0 });
    const remaining = [];
    const failureDetails = [];
    try {
      for (const asset of bulkFiles) {
        let filePath = null;
        const ext = getExtension(asset);
        const filename = getFileName(asset);
        const bookTitle = filename.replace(/\.[^.]+$/, "").trim() || "Untitled book";
        try {
          const folder = ext === "pdf" ? "pdfs" : ext === "txt" ? "texts" : "documents";
          filePath = await uploadAsset(asset, folder);
          const { error } = await supabase.from("books").insert({
            title: bookTitle, author: "S.Y MARUBUCI",
            category: null, description: null,
            file_url: filePath, cover_image_url: null,
            file_type: ext, is_paid: paid, price: paid ? Number(price) : 0
          });
          if (error) throw error;
        } catch (e) {
          failed += 1;
          remaining.push(asset);
          failureDetails.push(`${filename}: ${e?.message || "Unknown upload error"}`);
          if (filePath) {
            try { await supabase.storage.from(BUCKET).remove([filePath]); } catch (_) {}
          }
        } finally {
          done += 1;
          setBulkProgress({ done, total, failed });
        }
      }
      Keyboard.dismiss();
      setBulkFiles(remaining);
      await loadBooks();
      Alert.alert(
        failed ? "Bulk upload finished with errors" : "Bulk upload complete",
        `${done - failed} book(s) uploaded successfully. ${failed} failed.${failed ? "\n\nDetails:\n" + failureDetails.slice(0, 3).join("\n") + (failed > 3 ? "\nMore errors not shown." : "") + "\n\nFailed files remain selected so you can retry them." : ""}`
      );
    } finally {
      setBusy(false);
    }
  }

  async function chooseCover() {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Permission needed", "Allow photo access to choose a cover.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], quality: 0.8
      });
      if (!result.canceled && result.assets?.length) setCoverFile(result.assets[0]);
    } catch (e) {
      Alert.alert("Image error", e?.message || "Could not choose image.");
    }
  }

  function getFileName(asset) {
    return asset?.name || asset?.fileName ||
      asset?.uri?.split("/").pop()?.split("?")[0] || "upload";
  }

  function safeName(name) {
    return String(name || "upload").replace(/[^a-zA-Z0-9._-]/g, "_");
  }

  function getExtension(asset) {
    const parts = getFileName(asset).split(".");
    return parts.length > 1 ? parts.pop().toLowerCase() : "";
  }

  function getMimeType(asset, ext) {
    if (asset?.mimeType) return asset.mimeType;
    const types = {
      pdf: "application/pdf", txt: "text/plain", doc: "application/msword",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp"
    };
    return types[ext] || "application/octet-stream";
  }

  async function uploadAsset(asset, folder) {
    if (!asset?.uri) throw new Error("Please select a valid file.");
    const ext = getExtension(asset);
    const path = `${folder}/${Date.now()}-${safeName(getFileName(asset))}`;
    let localPath = asset.uri;
    if (localPath.startsWith("file://")) localPath = localPath.replace("file://", "");
    let base64;
    try {
      base64 = await RNBlobUtil.fs.readFile(localPath, "base64");
    } catch (readError) {
      throw new Error("Could not read the selected file. Please choose it again and retry. " + (readError?.message || ""));
    }
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const { error } = await supabase.storage.from(BUCKET).upload(path, bytes.buffer, {
      contentType: getMimeType(asset, ext), upsert: false
    });
    if (error) throw error;
    return path;
  }

  async function saveBook(fileOverride = null) {
    const selectedBookFile = fileOverride || bookFile;
    if (!isAdmin) {
      Alert.alert("Not allowed", "Only the administrator can upload books.");
      return;
    }
    if (!title.trim() || !author.trim() || !selectedBookFile) {
      Alert.alert("Required", "Enter the book title, author, and choose a book file.");
      return;
    }
    const ext = getExtension(selectedBookFile);
    if (!["pdf", "txt", "doc", "docx"].includes(ext)) {
      Alert.alert("Unsupported file", "Choose PDF, TXT, DOC or DOCX.");
      return;
    }
    if (paid && (!price.trim() || !Number.isFinite(Number(price)) || Number(price) <= 0)) {
      Alert.alert("Price required", "Enter a valid book price.");
      return;
    }
    setBusy(true);
    let filePath = null;
    let coverPath = null;
    try {
      const folder = ext === "pdf" ? "pdfs" : ext === "txt" ? "texts" : "documents";
      filePath = await uploadAsset(selectedBookFile, folder);
      if (coverFile) coverPath = await uploadAsset(coverFile, "covers");
      const { error } = await supabase.from("books").insert({
        title: title.trim(), author: author.trim(),
        category: category.trim() || null,
        description: description.trim() || null,
        file_url: filePath, cover_image_url: coverPath,
        file_type: ext, is_paid: paid, price: paid ? Number(price) : 0
      });
      if (error) throw error;
      Alert.alert("Saved", "The book has been added to the library.");
      setTitle(""); setAuthor(""); setCategory(""); setDescription("");
      setPrice(""); setPaid(false); setBookFile(null); setCoverFile(null);
      await loadBooks();
    } catch (e) {
      const paths = [filePath, coverPath].filter(Boolean);
      if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
      Alert.alert("Upload failed", e?.message || "Could not upload this book.");
    } finally {
      setBusy(false);
    }
  }

  async function saveManuscriptAsBook() {
    if (!manuscript.trim()) {
      Alert.alert("Babu rubutu", "Ka fara magana ko ka rubuta abin da kake so.");
      return;
    }
    if (!title.trim() || !author.trim()) {
      Alert.alert("Cika bayanai", "Ka saka sunan littafi da sunan marubuci a sashen Add Books.");
      return;
    }
    try {
      const fileName = safeName(title.trim()) + ".txt";
      const path = RNBlobUtil.fs.dirs.DocumentDir + "/" + Date.now() + "-" + fileName;
      await RNBlobUtil.fs.writeFile(path, manuscript, "utf8");
      const asset = { uri: "file://" + path, name: fileName, type: "text/plain", mimeType: "text/plain" };
      await saveBook(asset);
    } catch (e) {
      Alert.alert("Ba a adana ba", e?.message || "An samu matsala wajen shirya rubutun.");
    }
  }

  function confirmDeleteBook(book) {
    if (!isAdmin) {
      Alert.alert("Not allowed", "Only the administrator can delete books.");
      return;
    }
    Alert.alert(
      "Delete this book?",
      `“${book?.title || "Untitled book"}” will be removed from the library. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteBook(book) }
      ]
    );
  }

  async function deleteBook(book) {
    if (!isAdmin || !book?.id) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("books").delete().eq("id", book.id);
      if (error) throw error;
      const paths = [book.file_url, book.cover_image_url]
        .filter(path => typeof path === "string" && path.trim());
      let storageWarning = "";
      if (paths.length) {
        const { error: storageError } = await supabase.storage.from(BUCKET).remove(paths);
        if (storageError) storageWarning = "\\nThe book was removed from the library, but its stored file could not be deleted.";
      }
      setBooks(current => current.filter(item => item.id !== book.id));
      Alert.alert("Deleted", `“${book.title || "Book"}” has been removed.${storageWarning}`);
    } catch (e) {
      Alert.alert("Delete failed", e?.message || "Could not delete this book.");
    } finally {
      setBusy(false);
    }
  }

  function offlineFilePath(book) {
    const id = String(book?.id || book?.file_url || "book").replace(/[^a-zA-Z0-9_-]/g, "_");
    const ext = String(book?.file_type || "pdf").toLowerCase();
    return `${RNBlobUtil.fs.dirs.DocumentDir}/ashman-novel-library/${id}.${ext}`;
  }

  async function ensureOfflineBook(book) {
    const targetPath = offlineFilePath(book);
    if (await RNBlobUtil.fs.exists(targetPath)) return targetPath;

    const folder = `${RNBlobUtil.fs.dirs.DocumentDir}/ashman-novel-library`;
    if (!(await RNBlobUtil.fs.exists(folder))) await RNBlobUtil.fs.mkdir(folder);

    const { data, error } = await supabase.storage.from(BUCKET)
      .createSignedUrl(book.file_url, 3600);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error("Supabase did not provide a file link.");

    const response = await RNBlobUtil.config({ path: targetPath })
      .fetch("GET", data.signedUrl);
    const status = response.info().status;
    if (status < 200 || status >= 300) {
      try { await RNBlobUtil.fs.unlink(targetPath); } catch (_) {}
      throw new Error(`Could not download this book (HTTP ${status}).`);
    }
    return targetPath;
  }

  async function downloadBookForOffline(book) {
    if (book?.is_paid) {
      Alert.alert("Paid book", "This book is not available for offline download until secure payment access is connected.");
      return;
    }
    const type = String(book?.file_type || "").toLowerCase();
    if (!["pdf", "txt"].includes(type)) {
      Alert.alert("Format not ready", "Offline reading currently supports PDF and TXT books.");
      return;
    }
    setBusy(true);
    try {
      await ensureOfflineBook(book);
      Alert.alert("Saved for offline reading", `“${book.title || "Book"}” is now saved on this phone. You can read it without data.`);
    } catch (e) {
      Alert.alert("Download failed", e?.message || "Connect to the internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function openBook(book) {
    if (book?.is_paid) {
      Alert.alert("Paid book",
        "Payment verification and secure purchase access have not yet been connected.");
      return;
    }
    if (!book?.file_url || typeof book.file_url !== "string") {
      Alert.alert("File missing", "The file path for this book is missing.");
      return;
    }
    const fileType = String(book.file_type || "").toLowerCase();
    if (!["pdf", "txt"].includes(fileType)) {
      Alert.alert("Format not ready",
        "DOC/DOCX can be uploaded, but must be converted before in-app reading is available.");
      return;
    }
    setBusy(true);
    try {
      const localPath = await ensureOfflineBook(book);
      if (fileType === "txt") {
        const rawText = await RNBlobUtil.fs.readFile(localPath, "utf8");
        if (!rawText.trim()) throw new Error("This book contains no text.");
        setReaderText(rawText);
        setReaderPage(0); setReaderUrl(""); setSelected(book);
      } else {
        setReaderText(""); setReaderPage(0); setReaderUrl("file://" + localPath);
        setSelected(book);
      }
    } catch (e) {
      Alert.alert("Could not open book", e?.message || "Connect to the internet once to save this book for offline reading.");
    } finally {
      setBusy(false);
    }
  }

  function closeReader() {
    setSelected(null); setReaderUrl(""); setReaderText(""); setReaderPage(0);
  }

  if (introVisible) {
    return <SafeAreaView style={styles.splashPage}>
      <StatusBar barStyle="light-content" backgroundColor="#123d2b" />
      <View style={styles.splashGlow} />
      <Image source={require("./assets/ashman-novel-library-icon.png")} style={styles.splashLogoImage} resizeMode="contain" />
      <Text style={styles.splashTitle}>ASHMAN</Text>
      <Text style={styles.splashTitleSecond}>NOVEL LIBRARY</Text>
      <View style={styles.splashDivider} />
      <Text style={styles.splashAuthor}>S.Y MARUBUCI</Text>
      <Text style={styles.splashTagline}>A world of stories, one page at a time.</Text>
      <ActivityIndicator style={styles.splashLoader} color="#e5c36a" size="small" />
      <Text style={styles.splashFooter}>YOUR PERSONAL READING SPACE</Text>
    </SafeAreaView>;
  }

  if (loading) {
    return <View style={styles.center}>
      <ActivityIndicator size="large" color="#176b40" />
      <Text style={styles.loadingText}>Loading ASHMAN NOVEL LIBRARY…</Text>
    </View>;
  }

  if (!session) {
    return <SafeAreaView style={styles.authPage}>
      <StatusBar barStyle="light-content" backgroundColor="#123d2b" />
      <ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled">
        <View style={styles.authHero}>
          <Image source={require("./assets/ashman-novel-library-icon.png")} style={styles.authLogoImage} resizeMode="contain" />
          <Text style={styles.authBrand}>ASHMAN</Text>
          <Text style={styles.authBrandSecond}>NOVEL LIBRARY</Text>
          <View style={styles.authGoldLine} />
          <Text style={styles.authByline}>A WORLD OF STORIES</Text>
        </View>
        <View style={styles.authCard}>
          <Text style={styles.authEyebrow}>{isRegister ? "JOIN OUR READING COMMUNITY" : "WELCOME TO YOUR LIBRARY"}</Text>
          <Text style={styles.authTitle}>{isRegister ? "Create your account" : "Welcome back"}</Text>
          <Text style={styles.authDescription}>{isRegister
            ? "Create a free account and discover your next favourite story."
            : "Sign in to continue reading your favourite stories."}</Text>
          <Text style={styles.label}>EMAIL ADDRESS</Text>
          <TextInput style={styles.authInput} placeholder="name@example.com" placeholderTextColor="#98a69d"
            value={email} onChangeText={setEmail} keyboardType="email-address"
            autoCapitalize="none" autoCorrect={false} />
          <Text style={styles.label}>PASSWORD</Text>
          <TextInput style={styles.authInput} placeholder="Enter your password" placeholderTextColor="#98a69d"
            value={password} onChangeText={setPassword} secureTextEntry />
          <TouchableOpacity style={[styles.primaryButton, styles.authPrimaryButton]}
            onPress={authenticate} disabled={busy} activeOpacity={0.88}>
            {busy ? <ActivityIndicator color="#fff" /> :
              <Text style={styles.buttonText}>{isRegister ? "CREATE ACCOUNT" : "SIGN IN"}</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setIsRegister(v => !v)} style={styles.switchButton}>
            <Text style={styles.switchText}>{isRegister
              ? "Already have an account? Sign in"
              : "New here? Create a free account"}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.authFooter}>By S.Y MARUBUCI  •  YOUR PERSONAL READING SPACE</Text>
      </ScrollView>
    </SafeAreaView>;
  }

  if (selected) {
    return <SafeAreaView style={[styles.reader, { backgroundColor: readerColors.background }]}>
      <StatusBar barStyle={readerTheme === "dark" ? "light-content" : "dark-content"} />
      <View style={[styles.readerHeader, { backgroundColor: readerColors.background, borderBottomColor: readerColors.border }]}>
        <TouchableOpacity onPress={closeReader}><Text style={styles.link}>‹ Back</Text></TouchableOpacity>
        <Text numberOfLines={1} style={[styles.readerTitle, { color: readerColors.text }]}>{selected.title}</Text>
      </View>
      <View style={[styles.readerTools, { backgroundColor: readerColors.background, borderBottomColor: readerColors.border }]}>
        <Text style={[styles.readerToolLabel, { color: readerColors.text }]}>Reading theme</Text>
        {[
          { key: "light", label: "White" },
          { key: "dark", label: "Black" },
          { key: "grey", label: "Grey" }
        ].map(option => (
          <TouchableOpacity key={option.key}
            onPress={() => setReaderTheme(option.key)}
            style={[styles.themeButton, { backgroundColor: readerTheme === option.key ? "#176b40" : readerColors.button }]}>
            <Text style={{ color: readerTheme === option.key ? "#ffffff" : readerColors.text, fontWeight: "700" }}>{option.label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={[styles.fontButton, { backgroundColor: readerColors.button }]}
          onPress={() => { setReaderFontSize(size => Math.max(12, size - 2)); setPdfScale(scale => Math.max(1, Number((scale - 0.2).toFixed(2)))); }}>
          <Text style={{ color: readerColors.text, fontWeight: "900" }}>A−</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.fontButton, { backgroundColor: readerColors.button }]}
          onPress={() => { setReaderFontSize(size => Math.min(40, size + 2)); setPdfScale(scale => Math.min(3, Number((scale + 0.2).toFixed(2)))); }}>
          <Text style={{ color: readerColors.text, fontWeight: "900" }}>A+</Text>
        </TouchableOpacity>
      </View>
      {String(selected.file_type || "").toLowerCase() === "pdf" ? (
        readerUrl ? <View style={{ flex: 1, backgroundColor: readerColors.background }}>
          <Pdf key={readerUrl} source={{ uri: readerUrl }} trustAllCerts={false}
            scale={pdfScale} minScale={1} maxScale={3} fitPolicy={0}
            horizontal={true} enablePaging={true}
            style={[styles.pdf, { backgroundColor: readerColors.background }]}
            onError={e => Alert.alert("PDF error", String(e?.message || e))} />
        </View> :
        <View style={styles.center}><Text>PDF URL is missing.</Text></View>
      ) : (
        <View style={[styles.textReader, { backgroundColor: readerColors.background }]} {...textSwipeResponder.panHandlers}>
          <View style={[styles.textPageContent, { backgroundColor: readerColors.background }]}>
            <Text style={[styles.pageText, { color: readerColors.text, fontSize: readerFontSize, lineHeight: Math.round(readerFontSize * 1.65) }]}>{textPages[readerPage] || ""}</Text>
          </View>
          <View style={[styles.pageIndicator, { backgroundColor: readerColors.background, borderTopColor: readerColors.border }]}>
            <Text style={[styles.pageNumber, { color: readerColors.text }]}>{readerPage + 1} / {textPages.length}</Text>
          </View>
        </View>
      )}
    </SafeAreaView>;
  }

  return <SafeAreaView style={styles.page}>
    <StatusBar barStyle="dark-content" />
    <View style={styles.topBar}>
      <View style={styles.brandBlock}>
        <Image source={require("./assets/ashman-novel-library-icon.png")} style={styles.headerLogo} resizeMode="contain" />
        <View style={styles.brandTextBlock}>
          <Text style={styles.mainTitle}>ASHMAN NOVEL LIBRARY</Text>
          <Text style={styles.subTitle}>{isAdmin ? "Administrator" : "Your reading library"}</Text>
        </View>
      </View>
      <TouchableOpacity onPress={signOut}><Text style={styles.link}>Logout</Text></TouchableOpacity>
    </View>

    {isAdmin && <ScrollView style={styles.adminPanel}
      contentContainerStyle={styles.adminContent} keyboardShouldPersistTaps="handled">
      <Text style={styles.sectionTitle}>Voice Book Writer 🎙️</Text>
      <Text style={styles.bulkHint}>Yi magana, app zai juya muryarka zuwa rubutu. Ka duba rubutun kafin ka adana shi.</Text>
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
        <TouchableOpacity style={[styles.secondaryButton, { flex: 1, borderColor: speechLang === "ha-NG" ? "#176b40" : "#cbd9cf" }]} onPress={() => setSpeechLang("ha-NG")}><Text style={styles.secondaryButtonText}>Hausa</Text></TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, { flex: 1, borderColor: speechLang === "en-NG" ? "#176b40" : "#cbd9cf" }]} onPress={() => setSpeechLang("en-NG")}><Text style={styles.secondaryButtonText}>English</Text></TouchableOpacity>
      </View>
      <TouchableOpacity style={styles.primaryButton} onPress={isDictating ? stopDictation : startDictation}>
        <Text style={styles.buttonText}>{isDictating ? "■ Dakatar da ɗaukar murya" : "🎙️ Fara magana"}</Text>
      </TouchableOpacity>
      <TextInput style={[styles.input, styles.multiline, { minHeight: 170 }]} multiline value={manuscript} onChangeText={setManuscript} placeholder="Rubutun da ka faɗa zai bayyana a nan. Kana iya gyara shi..." placeholderTextColor="#8a978e" />
      <TouchableOpacity style={styles.secondaryButton} onPress={() => setManuscript("")}><Text style={styles.secondaryButtonText}>Share rubutu</Text></TouchableOpacity>
      <TouchableOpacity style={styles.primaryButton} onPress={saveManuscriptAsBook} disabled={busy}>
        <Text style={styles.buttonText}>Adana rubutun a matsayin littafi</Text>
      </TouchableOpacity>
      <Text style={styles.sectionTitle}>Add Books</Text>
      <Text style={styles.bulkHint}>Select as many novels as you want. The filename becomes each book title, and the file format is detected automatically.</Text>
      <TouchableOpacity style={styles.secondaryButton} onPress={chooseBulkBooks} disabled={busy}>
        <Text style={styles.secondaryButtonText}>{bulkFiles.length ? `${bulkFiles.length} book file(s) selected` : "Choose Book Files (PDF / TXT / DOC / DOCX)"}</Text>
      </TouchableOpacity>
      {bulkFiles.slice(0, 6).map((file, index) => (
        <Text key={`${getFileName(file)}-${index}`} style={styles.bulkFile} numberOfLines={1}>• {getFileName(file)}</Text>
      ))}
      {bulkFiles.length > 6 && <Text style={styles.bulkFile}>And {bulkFiles.length - 6} more file(s)</Text>}
      <Text style={styles.fieldLabel}>Book Access</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <TouchableOpacity style={[styles.secondaryButton, { flex: 1, borderColor: !paid ? "#176b40" : "#cbd9cf", backgroundColor: !paid ? "#e5f1e8" : "#fff" }]} onPress={() => setPaid(false)}>
          <Text style={styles.secondaryButtonText}>Free {!paid ? "✓" : ""}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondaryButton, { flex: 1, borderColor: paid ? "#176b40" : "#cbd9cf", backgroundColor: paid ? "#e5f1e8" : "#fff" }]} onPress={() => setPaid(true)}>
          <Text style={styles.secondaryButtonText}>Paid {paid ? "✓" : ""}</Text>
        </TouchableOpacity>
      </View>
      {paid && <TextInput style={styles.input} placeholder="Price per book (₦)" keyboardType="numeric" value={price} onChangeText={setPrice} />}
      {bulkProgress.total > 0 && <Text style={styles.bulkHint}>Progress: {bulkProgress.done}/{bulkProgress.total} • Failed: {bulkProgress.failed}</Text>}
      <TouchableOpacity style={styles.primaryButton} onPress={uploadBulkBooks} disabled={busy || !bulkFiles.length}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Upload Selected Books</Text>}
      </TouchableOpacity>
    </ScrollView>}

    <View style={styles.libraryHeader}>
      <Text style={styles.sectionTitle}>Library ({books.filter(item => (item.title || "").trim().toLowerCase() !== "attajiri").length})</Text>
      <TouchableOpacity onPress={loadBooks}><Text style={styles.link}>Refresh</Text></TouchableOpacity>
    </View>
    {busy && <ActivityIndicator style={styles.listLoader} color="#176b40" />}
    <FlatList data={books.filter(item => (item.title || "").trim().toLowerCase() !== "attajiri")} keyExtractor={item => String(item.id)}
      contentContainerStyle={styles.bookList}
      ListEmptyComponent={<Text style={styles.empty}>No novels have been added yet.</Text>}
      renderItem={({ item }) => (
        <View style={styles.bookCard}>
          <TouchableOpacity style={styles.bookOpenArea} onPress={() => openBook(item)} disabled={busy}>
            <View style={styles.cover}><Text style={styles.coverIcon}>📚</Text></View>
            <View style={styles.bookInfo}>
              <Text style={styles.bookTitle}>{item.title || "Untitled book"}</Text>
              <Text style={styles.bookAuthor}>{item.author || "Unknown author"}</Text>
              {!!item.category && <Text style={styles.muted}>{item.category}</Text>}
              {!!item.description && <Text numberOfLines={2} style={styles.muted}>{item.description}</Text>}
              <Text style={styles.price}>{item.is_paid ? `₦${item.price}` : "FREE"}</Text>
            </View>
          </TouchableOpacity>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
            <TouchableOpacity style={styles.secondaryButton}
              onPress={() => downloadBookForOffline(item)} disabled={busy}>
              <Text style={styles.secondaryButtonText}>Save offline</Text>
            </TouchableOpacity>
            {isAdmin && (
              <TouchableOpacity style={styles.deleteBookButton}
                onPress={() => confirmDeleteBook(item)} disabled={busy}>
                <Text style={styles.deleteBookText}>Delete book</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  splashPage: { flex: 1, backgroundColor: "#123d2b", alignItems: "center", justifyContent: "center", paddingHorizontal: 28, overflow: "hidden" },
  splashGlow: { position: "absolute", width: 330, height: 330, borderRadius: 165, backgroundColor: "#1b5b3e", opacity: 0.55, top: "18%" },
  splashLogoImage: { width: 150, height: 150, borderRadius: 28, marginBottom: 18 },
  splashBook: { fontSize: 55 },
  splashTitle: { color: "#ffffff", fontSize: 31, fontWeight: "900", letterSpacing: 4 },
  splashTitleSecond: { color: "#e5c36a", fontSize: 23, fontWeight: "800", letterSpacing: 2, marginTop: 2 },
  splashDivider: { width: 62, height: 3, backgroundColor: "#e5c36a", borderRadius: 2, marginTop: 22, marginBottom: 14 },
  splashAuthor: { color: "#ffffff", fontSize: 15, fontWeight: "800", letterSpacing: 3 },
  splashTagline: { color: "#d8e6dc", fontSize: 12, marginTop: 13, letterSpacing: 0.4, textAlign: "center" },
  splashLoader: { marginTop: 38 },
  splashFooter: { position: "absolute", bottom: 34, color: "#a9c5b3", fontSize: 9, fontWeight: "700", letterSpacing: 2 },
  page: { flex: 1, backgroundColor: "#f6f8f5" },
  authPage: { flex: 1, backgroundColor: "#123d2b" },
  authContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingTop: 24, paddingBottom: 18 },
  authHero: { alignItems: "center", paddingTop: 12, paddingBottom: 25 },
  authLogoImage: { width: 82, height: 82, borderRadius: 18, marginBottom: 13 },
  authLogo: { fontSize: 38 },
  authBrand: { color: "#ffffff", fontSize: 27, fontWeight: "900", letterSpacing: 4 },
  authBrandSecond: { color: "#e5c36a", fontSize: 18, fontWeight: "800", letterSpacing: 2, marginTop: 1 },
  authGoldLine: { width: 42, height: 2, borderRadius: 2, backgroundColor: "#e5c36a", marginTop: 13, marginBottom: 9 },
  authByline: { color: "#b9d0c1", fontSize: 9, fontWeight: "800", letterSpacing: 2 },
  authCard: { backgroundColor: "#ffffff", borderRadius: 22, padding: 22, borderWidth: 1, borderColor: "#e5c36a", elevation: 8 },
  authEyebrow: { color: "#a17b2d", fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  authTitle: { color: "#173b2a", fontSize: 25, fontWeight: "900", marginTop: 9 },
  authDescription: { color: "#718078", fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 18 },
  label: { color: "#355443", fontSize: 11, fontWeight: "900", letterSpacing: 0.8, marginBottom: 7, marginTop: 10 },
  authInput: { backgroundColor: "#f7faf7", borderWidth: 1, borderColor: "#dce7df", borderRadius: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12, color: "#17251d", marginBottom: 8, fontSize: 14 },
  authPrimaryButton: { minHeight: 52, borderRadius: 12, marginTop: 15, marginBottom: 4 },
  authFooter: { color: "#a9c5b3", fontSize: 9, fontWeight: "700", letterSpacing: 1, textAlign: "center", marginTop: 22, marginBottom: 8 },
  authContentUnusedLegacy: { flexGrow: 1, justifyContent: "center", padding: 24 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#fff", padding: 24 },
  loadingText: { marginTop: 12, color: "#355443", fontSize: 14 },
  logo: { fontSize: 58, textAlign: "center", marginBottom: 10 },
  mainTitle: { color: "#176b40", fontSize: 20, fontWeight: "900", letterSpacing: 0.5 },
  subTitle: { color: "#b18a36", fontSize: 13, fontWeight: "700", marginTop: 4 },
  authTitle: { color: "#173b2a", fontSize: 23, fontWeight: "800", marginTop: 36, marginBottom: 20 },
  label: { color: "#355443", fontSize: 13, fontWeight: "700", marginBottom: 7, marginTop: 10 },
  input: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#d9e3dc", borderRadius: 10, paddingHorizontal: 13, paddingVertical: 12, color: "#17251d", marginBottom: 12, fontSize: 14 },
  multiline: { minHeight: 82, textAlignVertical: "top" },
  primaryButton: { minHeight: 48, borderRadius: 10, backgroundColor: "#176b40", alignItems: "center", justifyContent: "center", paddingHorizontal: 16, marginTop: 8, marginBottom: 10 },
  buttonText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  switchButton: { alignItems: "center", padding: 12 },
  switchText: { color: "#176b40", fontWeight: "700", textAlign: "center" },
  info: { color: "#718078", textAlign: "center", fontSize: 12, marginTop: 18, lineHeight: 18 },
  topBar: { paddingHorizontal: 17, paddingTop: 25, paddingBottom: 15, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e4ebe6", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brandBlock: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  brandTextBlock: { flexShrink: 1 },
  headerLogo: { width: 42, height: 42, borderRadius: 8 },
  link: { color: "#176b40", fontWeight: "800", fontSize: 14, padding: 5 },
  adminPanel: { maxHeight: 520, backgroundColor: "#edf4ee", margin: 12, borderRadius: 12 },
  adminContent: { padding: 13 },
  fieldLabel: { color: "#173b2a", fontSize: 15, fontWeight: "800", marginTop: 7, marginBottom: 3 },
  fieldHint: { color: "#66776c", fontSize: 12, lineHeight: 17, marginBottom: 7 },
  bulkPanel: { borderTopWidth: 1, borderTopColor: "#d3e0d6", marginTop: 8, paddingTop: 12 },
  bulkHint: { color: "#627368", fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 9 },
  bulkFile: { color: "#355443", fontSize: 12, marginBottom: 4 },
  sectionTitle: { color: "#173b2a", fontSize: 17, fontWeight: "800" },
  secondaryButton: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cbd9cf", borderRadius: 9, paddingVertical: 12, paddingHorizontal: 13, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  secondaryButtonText: { color: "#294b37", fontWeight: "700", textAlign: "center", fontSize: 13 },
  disabledButton: { opacity: 0.4 },
  libraryHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 17, paddingTop: 12, paddingBottom: 5 },
  listLoader: { marginVertical: 8 },
  bookList: { padding: 12, paddingBottom: 30, flexGrow: 1 },
  empty: { textAlign: "center", color: "#7b8980", marginTop: 35 },
  bookCard: { backgroundColor: "#fff", borderRadius: 12, padding: 12, marginBottom: 11, borderWidth: 1, borderColor: "#e3ebe5" },
  bookOpenArea: { flexDirection: "row" },
  deleteBookButton: { alignSelf: "flex-end", marginTop: 8, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 8, backgroundColor: "#fff0f0", borderWidth: 1, borderColor: "#e7b8b8" },
  deleteBookText: { color: "#b42318", fontWeight: "800", fontSize: 12 },
  cover: { width: 65, height: 88, borderRadius: 8, backgroundColor: "#e7f0e8", alignItems: "center", justifyContent: "center", marginRight: 12 },
  coverIcon: { fontSize: 30 },
  bookInfo: { flex: 1, justifyContent: "center" },
  bookTitle: { color: "#183b29", fontSize: 16, fontWeight: "800", marginBottom: 4 },
  bookAuthor: { color: "#9a7834", fontWeight: "700", fontSize: 13, marginBottom: 3 },
  muted: { color: "#6f7d74", fontSize: 12, marginTop: 2 },
  price: { color: "#176b40", fontSize: 13, fontWeight: "900", marginTop: 7 },
  reader: { flex: 1, backgroundColor: "#fff" },
  readerHeader: { minHeight: 66, paddingHorizontal: 12, paddingTop: 10, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#e4ebe6" },
  readerTitle: { flex: 1, color: "#183b29", fontWeight: "800", fontSize: 15, marginLeft: 12 },
  readerTools: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7, paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: 1 },
  readerToolLabel: { fontSize: 12, fontWeight: "800", marginRight: 2 },
  themeButton: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  fontButton: { borderRadius: 8, minWidth: 38, alignItems: "center", paddingHorizontal: 9, paddingVertical: 8 },
  pdf: { flex: 1, width: "100%" },
  textReader: { flex: 1 },
  textPageContent: { padding: 20, paddingBottom: 40 },
  pageText: { color: "#202820", fontSize: 17, lineHeight: 29, textAlign: "left" },
  pageIndicator: { alignItems: "center", justifyContent: "center", paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#e5eae6" },
  pageNumber: { color: "#526258", fontSize: 12, fontWeight: "700" },
});
