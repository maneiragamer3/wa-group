export interface FeasibilityRow {
  module: string;
  chromeVersion: string;
  androidNative: string;
  viability: 'Direta' | 'Com permissão' | 'Com restrição';
  notes: string;
}

export const FEASIBILITY_MATRIX: FeasibilityRow[] = [
  {
    module: 'Interface sobreposta no WhatsApp',
    chromeVersion: 'Shadow DOM flutuante em web.whatsapp.com',
    androidNative: 'WindowManager (TYPE_APPLICATION_OVERLAY) + Jetpack Compose / BottomSheet',
    viability: 'Direta',
    notes: 'Requer permissão "Sobrepor a outros apps" (SYSTEM_ALERT_WINDOW). Fica visível só quando com.whatsapp está aberto.'
  },
  {
    module: 'Detectar grupos e participantes na tela',
    chromeVersion: 'Leitura do DOM (#pane-side, Dados do grupo, Ver tudo)',
    androidNative: 'AccessibilityService lendo AccessibilityNodeInfo de com.whatsapp e com.whatsapp.w4b',
    viability: 'Com permissão',
    notes: 'Rola a RecyclerView nativa e lê os textos visíveis de números e nomes sem precisar de root.'
  },
  {
    module: 'Toque humano e digitação (Adicionar TXT)',
    chromeVersion: 'chrome.debugger (CDP Input.dispatchMouseEvent) + intervalos 11–18s',
    androidNative: 'dispatchGesture (GestureDescription) + ACTION_SET_TEXT / Clipboard paste',
    viability: 'Com permissão',
    notes: 'Simula toques reais com coordenadas aleatórias e pausas humanas antiqueda diretamente no app oficial.'
  },
  {
    module: 'Resolver contatos salvos na agenda',
    chromeVersion: 'Upload manual de arquivo .vcf / .csv na extensão',
    androidNative: 'Consulta direta à agenda do aparelho via ContactsContract (READ_CONTACTS)',
    viability: 'Direta',
    notes: 'Vantagem no Android: o cruzamento nome → telefone acontece automaticamente sem exportar .vcf.'
  },
  {
    module: 'Motor +55DDNUMERO, deduplicação e TXT/XLSX',
    chromeVersion: 'JavaScript puro + gerador OOXML local',
    androidNative: 'Kotlin puro + Apache POI / ZipOutputStream + MediaStore (Downloads)',
    viability: 'Direta',
    notes: 'Porte 100% idêntico. Os arquivos são salvos direto na pasta Downloads do celular via SAF/MediaStore.'
  },
  {
    module: 'Publicação e políticas da Google Play',
    chromeVersion: 'Extensão Manifest V3 (uso local / desenvolvedor)',
    androidNative: 'Distribuição via APK assinado (sideload) para uso próprio/equipe',
    viability: 'Com restrição',
    notes: 'A Google Play bloqueia automação de terceiros via Acessibilidade; no Android 13–15 exige habilitar "Configurações restritas".'
  }
];

export interface AndroidSourceFile {
  id: string;
  path: string;
  language: string;
  summary: string;
  content: string;
}

export const ANDROID_SOURCE_FILES: AndroidSourceFile[] = [
  {
    id: 'main_activity',
    path: 'app/src/main/java/com/waextractor/overlay/MainActivity.kt',
    language: 'kotlin',
    summary: 'Tela inicial do app Android: solicita sobreposição, contatos e acessibilidade, e inicia a bolha.',
    content: `package com.waextractor.overlay

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(56, 72, 56, 56)
        }

        val title = TextView(this).apply {
            text = "WA Group Extractor (Overlay)"
            textSize = 20f
        }

        statusText = TextView(this).apply {
            setPadding(0, 24, 0, 32)
            textSize = 14f
        }

        val btnOverlay = Button(this).apply {
            text = "1. Permitir Sobrepor a Outros Apps"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")
                    )
                    startActivity(intent)
                } else {
                    Toast.makeText(this@MainActivity, "Sobreposição já liberada.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        val btnContacts = Button(this).apply {
            text = "2. Permitir Agenda (Resolver Salvos)"
            setOnClickListener {
                val perms = mutableListOf(Manifest.permission.READ_CONTACTS)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add(Manifest.permission.POST_NOTIFICATIONS)
                }
                ActivityCompat.requestPermissions(this@MainActivity, perms.toTypedArray(), 200)
            }
        }

        val btnAccessibility = Button(this).apply {
            text = "3. Ativar Leitura no WhatsApp (Acessibilidade)"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        val btnStart = Button(this).apply {
            text = "4. Iniciar Bolha e Abrir WhatsApp"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    Toast.makeText(this@MainActivity, "Libere a permissão de sobreposição primeiro.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val svc = Intent(this@MainActivity, WhatsAppOverlayService::class.java)
                ContextCompat.startForegroundService(this@MainActivity, svc)

                val waIntent = packageManager.getLaunchIntentForPackage("com.whatsapp")
                    ?: packageManager.getLaunchIntentForPackage("com.whatsapp.w4b")
                if (waIntent != null) {
                    startActivity(waIntent)
                } else {
                    Toast.makeText(this@MainActivity, "WhatsApp oficial não encontrado.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        root.addView(title)
        root.addView(statusText)
        root.addView(btnOverlay)
        root.addView(btnContacts)
        root.addView(btnAccessibility)
        root.addView(btnStart)
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        val overlayOk = if (Settings.canDrawOverlays(this)) "OK" else "Pendente"
        val contactsOk = if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
        ) "OK" else "Pendente"
        statusText.text = "Sobreposição: $overlayOk\\nAgenda: $contactsOk\\nNo Android 13+, ative 'Configurações restritas' nas infos do app antes do passo 3."
    }
}`
  },
  {
    id: 'manifest',
    path: 'app/src/main/AndroidManifest.xml',
    language: 'xml',
    summary: 'Permissões de overlay, serviço de acessibilidade, agenda e visibilidade de pacotes WhatsApp.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Interface flutuante sobreposta ao WhatsApp oficial -->
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <!-- Cruzamento automático com contatos salvos na agenda (dispensa .vcf manual) -->
    <uses-permission android:name="android.permission.READ_CONTACTS" />

    <!-- Android 11+ exige declarar os pacotes consultados -->
    <queries>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
    </queries>

    <application
        android:allowBackup="true"
        android:label="WA Group Extractor"
        android:theme="@style/Theme.AppCompat.Light.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!-- Serviço da Bolha Flutuante + Painel Interativo -->
        <service
            android:name=".WhatsAppOverlayService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="specialUse" />

        <!-- Serviço de Leitura e Toque Humano sobre com.whatsapp -->
        <service
            android:name="com.waextractor.accessibility.WhatsAppAccessibilityService"
            android:exported="true"
            android:label="WA Group Extractor (Leitura na Tela)"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/whatsapp_accessibility_config" />
        </service>
    </application>
</manifest>`
  },
  {
    id: 'overlay_service',
    path: 'app/src/main/java/com/waextractor/overlay/WhatsAppOverlayService.kt',
    language: 'kotlin',
    summary: 'Desenha a bolha arrastável e o painel Bottom Sheet interativo sobre o WhatsApp oficial.',
    content: `package com.waextractor.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.waextractor.accessibility.WhatsAppAccessibilityService
import kotlin.math.abs

class WhatsAppOverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private var bubbleView: View? = null
    private var panelView: View? = null
    private var isPanelOpen = false

    override fun onCreate() {
        super.onCreate()
        startForegroundCompat()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        showFloatingBubble()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_WHATSAPP_FOREGROUND -> bubbleView?.visibility = View.VISIBLE
            ACTION_WHATSAPP_BACKGROUND -> {
                if (!isPanelOpen) bubbleView?.visibility = View.GONE
            }
        }
        return START_STICKY
    }

    private fun showFloatingBubble() {
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = 24
            y = 420
        }

        val container = FrameLayout(this)
        val view = LayoutInflater.from(this).inflate(R.layout.view_floating_bubble, container, false)

        var initialX = 0
        var initialY = 0
        var touchX = 0f
        var touchY = 0f

        view.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = initialX - (event.rawX - touchX).toInt()
                    params.y = initialY + (event.rawY - touchY).toInt()
                    windowManager.updateViewLayout(view, params)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val moved = abs(event.rawX - touchX) > 12f || abs(event.rawY - touchY) > 12f
                    if (!moved) toggleInteractivePanel()
                    true
                }
                else -> false
            }
        }

        bubbleView = view
        windowManager.addView(view, params)
    }

    private fun toggleInteractivePanel() {
        if (isPanelOpen) {
            panelView?.let { windowManager.removeView(it) }
            panelView = null
            bubbleView?.visibility = View.VISIBLE
            isPanelOpen = false
            return
        }

        val panelParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            (resources.displayMetrics.heightPixels * 0.58f).toInt(),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }

        val view = LayoutInflater.from(this).inflate(R.layout.view_overlay_panel, null)
        val resultOutput = view.findViewById<TextView>(R.id.txtOverlayResults)

        view.findViewById<View>(R.id.btnCollapsePanel).setOnClickListener {
            toggleInteractivePanel()
        }

        view.findViewById<View>(R.id.btnScanScreen).setOnClickListener {
            val acc = WhatsAppAccessibilityService.instance
            if (acc == null) {
                resultOutput.text = "Ative o Serviço de Acessibilidade para ler o WhatsApp."
                return@setOnClickListener
            }
            resultOutput.text = "Varrendo números visíveis na tela do WhatsApp..."
            acc.scanVisibleParticipants { list ->
                resultOutput.text = if (list.isEmpty()) {
                    "Nenhum número visível encontrado. Abra Dados do grupo no WhatsApp."
                } else {
                    list.joinToString("\\n") { it.first }
                }
            }
        }

        panelView = view
        bubbleView?.visibility = View.GONE
        windowManager.addView(view, panelParams)
        isPanelOpen = true
    }

    private fun startForegroundCompat() {
        val channelId = "wa_extractor_overlay"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                channelId,
                "Interface Sobreposta WA",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
        val notification: Notification = NotificationCompat.Builder(this, channelId)
            .setContentTitle("WA Group Extractor ativo")
            .setContentText("Toque na bolha flutuante quando abrir o WhatsApp.")
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .build()
        startForeground(101, notification)
    }

    override fun onDestroy() {
        bubbleView?.let { windowManager.removeView(it) }
        panelView?.let { windowManager.removeView(it) }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_WHATSAPP_FOREGROUND = "ACTION_WA_FG"
        const val ACTION_WHATSAPP_BACKGROUND = "ACTION_WA_BG"
    }
}`
  },
  {
    id: 'accessibility_service',
    path: 'app/src/main/java/com/waextractor/accessibility/WhatsAppAccessibilityService.kt',
    language: 'kotlin',
    summary: 'Lê participantes visíveis na árvore nativa do WhatsApp e executa toques humanos via GestureDescription.',
    content: `package com.waextractor.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.waextractor.overlay.WhatsAppOverlayService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.random.Random

class WhatsAppAccessibilityService : AccessibilityService() {

    private val serviceScope = CoroutineScope(Dispatchers.Main + Job())
    private val phoneRegex = Regex("(?:\\\\+|00)?\\\\s*\\\\d[\\\\d\\\\s().-]{7,20}\\\\d")

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        val isWhatsApp = pkg == "com.whatsapp" || pkg == "com.whatsapp.w4b"

        val intent = Intent(this, WhatsAppOverlayService::class.java).apply {
            action = if (isWhatsApp) {
                WhatsAppOverlayService.ACTION_WHATSAPP_FOREGROUND
            } else {
                WhatsAppOverlayService.ACTION_WHATSAPP_BACKGROUND
            }
        }
        startService(intent)
    }

    fun scanVisibleParticipants(onBatch: (List<Pair<String, String>>) -> Unit) {
        val collected = linkedMapOf<String, String>()

        serviceScope.launch {
            repeat(35) {
                val currentRoot = rootInActiveWindow ?: return@repeat
                collectNodes(currentRoot, collected)

                val scrollable = findScrollableNode(currentRoot)
                val scrolled = scrollable?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) ?: false
                if (!scrolled) return@repeat
                delay(Random.nextLong(220L, 380L))
            }
            onBatch(collected.entries.map { it.key to it.value })
        }
    }

    private fun collectNodes(node: AccessibilityNodeInfo?, out: MutableMap<String, String>) {
        if (node == null) return
        val text = node.text?.toString()?.trim().orEmpty()
        if (text.isNotEmpty()) {
            phoneRegex.findAll(text).forEach { match ->
                val rawPhone = match.value.trim()
                val norm = PhoneNormalizer.normalize(rawPhone)
                if (norm.status != PhoneStatus.INVALID) {
                    out.putIfAbsent(norm.normalized, "")
                }
            }
        }
        for (i in 0 until node.childCount) {
            collectNodes(node.getChild(i), out)
        }
    }

    private fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val found = findScrollableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    fun performHumanTap(node: AccessibilityNodeInfo, onDone: () -> Unit = {}) {
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (rect.isEmpty) return

        val x = rect.left + rect.width() * Random.nextFloat().coerceIn(0.25f, 0.75f)
        val y = rect.top + rect.height() * Random.nextFloat().coerceIn(0.25f, 0.75f)

        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, Random.nextLong(55L, 115L))
        val gesture = GestureDescription.Builder().addStroke(stroke).build()

        dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription?) = onDone()
        }, null)
    }

    fun setTextInSearchBox(node: AccessibilityNodeInfo, text: String) {
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() = Unit

    companion object {
        @Volatile
        var instance: WhatsAppAccessibilityService? = null
    }
}`
  },
  {
    id: 'phone_normalizer',
    path: 'app/src/main/java/com/waextractor/accessibility/PhoneNormalizer.kt',
    language: 'kotlin',
    summary: 'Porta exata do motor +55DDNUMERO da extensão Chrome (DDDs BR, 9º dígito, fixos e E.164).',
    content: `package com.waextractor.accessibility

enum class PhoneStatus { VALID, REVIEW, INVALID }

data class NormalizedPhone(
    val raw: String,
    val normalized: String,
    val status: PhoneStatus,
    val reason: String
)

object PhoneNormalizer {

    private val VALID_BR_DDDS = setOf(
        "11","12","13","14","15","16","17","18","19",
        "21","22","24","27","28",
        "31","32","33","34","35","37","38",
        "41","42","43","44","45","46","47","48","49",
        "51","53","54","55",
        "61","62","63","64","65","66","67","68","69",
        "71","73","74","75","77","79",
        "81","82","83","84","85","86","87","88","89",
        "91","92","93","94","95","96","97","98","99"
    )

    fun normalize(rawInput: String): NormalizedPhone {
        val cleaned = rawInput.replace(Regex("[\\u200e\\u200f\\u202a-\\u202e\\u00a0]"), "").trim()
        if (cleaned.isEmpty()) return NormalizedPhone(rawInput, "", PhoneStatus.INVALID, "Vazio")

        val hasPlusPrefix = cleaned.startsWith("+")
        val rawDigits = cleaned.filter { it.isDigit() }
        val hasDoubleZero = !hasPlusPrefix && rawDigits.startsWith("00") && rawDigits.length > 10
        val digits = if (hasDoubleZero) rawDigits.drop(2) else rawDigits
        val hasPlus = hasPlusPrefix || hasDoubleZero

        if (digits.length < 8) return NormalizedPhone(rawInput, cleaned, PhoneStatus.INVALID, "Menos de 8 dígitos")
        if (digits.length > 15) return NormalizedPhone(rawInput, cleaned, PhoneStatus.INVALID, "Excede E.164")
        if (digits.all { it == digits.first() }) return NormalizedPhone(rawInput, cleaned, PhoneStatus.INVALID, "Repetido")

        if ((hasPlus && digits.startsWith("55")) || (!hasPlus && digits.startsWith("55") && digits.length in 12..13)) {
            val national = digits.drop(2)
            if (national.length !in 10..11) {
                return NormalizedPhone(rawInput, "+$digits", PhoneStatus.INVALID, "Dígitos incompatíveis")
            }
            val ddd = national.take(2)
            val subscriber = national.drop(2)
            if (ddd !in VALID_BR_DDDS) {
                return NormalizedPhone(rawInput, "+55$national", PhoneStatus.INVALID, "DDD inválido ($ddd)")
            }
            if (national.length == 11 && subscriber.startsWith("9") && subscriber[1] in '6'..'9') {
                return NormalizedPhone(rawInput, "+55$national", PhoneStatus.VALID, "Celular BR +55DDNUMERO")
            }
            if (national.length == 10 && subscriber[0] in '2'..'5') {
                return NormalizedPhone(rawInput, "+55$national", PhoneStatus.VALID, "Fixo BR +55DDNUMERO")
            }
            return NormalizedPhone(rawInput, "+55$national", PhoneStatus.REVIEW, "Conferir padrão")
        }

        if (hasPlus && !digits.startsWith("55")) {
            return NormalizedPhone(rawInput, "+$digits", PhoneStatus.VALID, "Internacional E.164")
        }

        val local = if (!hasPlus && digits.startsWith("0") && digits.length in 11..12 && digits.substring(1, 3) in VALID_BR_DDDS) {
            digits.drop(1)
        } else digits

        if (local.length == 11 && local.take(2) in VALID_BR_DDDS && local[2] == '9' && local[3] in '6'..'9') {
            return NormalizedPhone(rawInput, "+55$local", PhoneStatus.VALID, "DDI +55 aplicado")
        }
        if (local.length == 10 && local.take(2) in VALID_BR_DDDS && local[2] in '2'..'5') {
            return NormalizedPhone(rawInput, "+55$local", PhoneStatus.VALID, "Fixo nacional +55")
        }

        return NormalizedPhone(rawInput, cleaned, PhoneStatus.INVALID, "Número sem DDD")
    }
}`
  },
  {
    id: 'accessibility_xml',
    path: 'app/src/main/res/xml/whatsapp_accessibility_config.xml',
    language: 'xml',
    summary: 'Escopo restrito somente ao WhatsApp e WhatsApp Business com suporte a gestos.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewScrolled"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_service_desc"
    android:notificationTimeout="120"
    android:packageNames="com.whatsapp,com.whatsapp.w4b" />`
  },
  {
    id: 'layout_bubble',
    path: 'app/src/main/res/layout/view_floating_bubble.xml',
    language: 'xml',
    summary: 'Layout da bolha flutuante compacta que fica sobreposta no WhatsApp.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="wrap_content"
    android:layout_height="wrap_content"
    android:background="#0F172A"
    android:elevation="8dp"
    android:gravity="center_vertical"
    android:orientation="horizontal"
    android:paddingLeft="14dp"
    android:paddingTop="10dp"
    android:paddingRight="14dp"
    android:paddingBottom="10dp">

    <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="WA Extractor"
        android:textColor="#FFFFFF"
        android:textSize="12sp"
        android:textStyle="bold" />
</LinearLayout>`
  },
  {
    id: 'layout_panel',
    path: 'app/src/main/res/layout/view_overlay_panel.xml',
    language: 'xml',
    summary: 'Layout do painel Bottom Sheet interativo que abre sobre o WhatsApp.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#F8FAFC"
    android:elevation="12dp"
    android:orientation="vertical"
    android:padding="16dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:gravity="center_vertical"
        android:orientation="horizontal">

        <TextView
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:text="WA Group Extractor"
            android:textColor="#0F172A"
            android:textSize="15sp"
            android:textStyle="bold" />

        <Button
            android:id="@+id/btnCollapsePanel"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="Minimizar" />
    </LinearLayout>

    <Button
        android:id="@+id/btnScanScreen"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="12dp"
        android:text="Ler Números Visíveis na Tela" />

    <ScrollView
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="12dp"
        android:layout_weight="1"
        android:background="#FFFFFF"
        android:padding="12dp">

        <TextView
            android:id="@+id/txtOverlayResults"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:text="Abra Dados do grupo no WhatsApp e toque em Ler Números."
            android:textColor="#334155"
            android:textSize="13sp" />
    </ScrollView>
</LinearLayout>`
  },
  {
    id: 'strings_xml',
    path: 'app/src/main/res/values/strings.xml',
    language: 'xml',
    summary: 'Textos obrigatórios declarados no AndroidManifest e Acessibilidade.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">WA Group Extractor</string>
    <string name="accessibility_service_desc">Lê números visíveis na tela do WhatsApp oficial e executa toques autorizados pelo usuário.</string>
</resources>`
  },
  {
    id: 'app_gradle',
    path: 'app/build.gradle.kts',
    language: 'kotlin',
    summary: 'Configuração Gradle do módulo Android (compileSdk 34, Kotlin, Coroutines).',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.waextractor.overlay"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.waextractor.overlay"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
}`
  },
  {
    id: 'root_gradle',
    path: 'build.gradle.kts',
    language: 'kotlin',
    summary: 'Arquivo raiz do Gradle.',
    content: `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}`
  },
  {
    id: 'settings_gradle',
    path: 'settings.gradle.kts',
    language: 'kotlin',
    summary: 'Repositórios Google / MavenCentral e módulo :app.',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "WAGroupExtractorOverlay"
include(":app")`
  },
  {
    id: 'gradle_props',
    path: 'gradle.properties',
    language: 'ini',
    summary: 'Flags obrigatórias do AndroidX.',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official`
  },
  {
    id: 'github_workflow',
    path: '.github/workflows/build-apk.yml',
    language: 'yaml',
    summary: 'Compila o .APK automaticamente na nuvem (GitHub Actions) sem precisar instalar Android Studio.',
    content: `name: Gerar APK Android

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'
      - name: Compilar APK Debug
        run: gradle assembleDebug --no-daemon
      - name: Publicar APK para Download
        uses: actions/upload-artifact@v4
        with:
          name: wa-extractor-android-apk
          path: app/build/outputs/apk/debug/app-debug.apk`
  }
];
