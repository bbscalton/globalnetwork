import 'dart:async';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'firebase_options.dart';
import 'models/customer.dart';
import 'screens/chat_screen.dart';
import 'screens/call_screen.dart';
import 'screens/home_screen.dart';
import 'screens/issue_screen.dart';
import 'screens/login_screen.dart';
import 'screens/payment_history_screen.dart';
import 'screens/pending_approval_screen.dart';
import 'screens/registration_wizard.dart';
import 'screens/settings_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/extend_service_screen.dart';
import 'services/api.dart';
import 'services/version_check.dart';
import 'theme.dart';

const r2BaseUrl = String.fromEnvironment(
  'R2_BASE',
  defaultValue: 'https://globalnetwork-media.neuereatec.workers.dev',
);

Future<bool> _initFirebase() async {
  if (!kFirebaseOptionsReady) return false;
  try {
    await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
    return true;
  } catch (_) {
    return false;
  }
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (!kIsWeb) {
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setSystemUIOverlayStyle(
      const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarDividerColor: Colors.transparent,
        systemNavigationBarIconBrightness: Brightness.light,
        statusBarIconBrightness: Brightness.light,
      ),
    );
  }
  final firebaseReady = _initFirebase();
  runApp(GlobalNetworkApp(firebaseReady: firebaseReady));
}

class GlobalNetworkApp extends StatelessWidget {
  const GlobalNetworkApp({super.key, required this.firebaseReady});

  final Future<bool> firebaseReady;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'GlobalNetwork',
      theme: GnTheme.dark(),
      home: BrandSplash(
        firebaseReady: firebaseReady,
        childBuilder: (ok) => ok ? const Gate() : const SetupScreen(),
      ),
    );
  }
}

class SetupScreen extends StatelessWidget {
  const SetupScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Image.asset(
              'assets/logo-gn.png',
              width: 96,
              height: 96,
              errorBuilder: (_, __, ___) => const Icon(Icons.public, size: 72, color: GnTheme.cyan),
            ),
            const SizedBox(height: 16),
            const Text('GlobalNetwork', style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            const Text(
              'Run `flutterfire configure` in customer-app/, set kFirebaseOptionsReady = true in lib/firebase_options.dart, then rebuild.',
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}

class Gate extends StatefulWidget {
  const Gate({super.key});

  @override
  State<Gate> createState() => _GateState();
}

class _GateState extends State<Gate> {
  late final GnApi api;
  late final VersionCheckService _versionCheck;
  User? user;
  CustomerAccount? account;
  String? linkError;
  var linking = false;
  StreamSubscription<User?>? _authSub;
  StreamSubscription<CustomerAccount?>? _customerSub;
  Timer? _dayTick;
  DateTime? _lastHeartbeat;
  
  // Version check state
  VersionCheckResult? _versionResult;
  bool _versionCheckDone = false;
  bool _updateDismissed = false;

  @override
  void initState() {
    super.initState();
    api = GnApi(r2BaseUrl: r2BaseUrl);
    _versionCheck = VersionCheckService();
    _checkAppVersion();
    _dayTick = Timer.periodic(const Duration(minutes: 1), (_) {
      if (!mounted || account == null) return;
      setState(() {});
    });
    _authSub = api.authChanges().listen((next) {
      if (!mounted) return;
      setState(() {
        user = next;
        account = null;
        linkError = null;
      });
      _customerSub?.cancel();
      if (next != null) {
        _bindCustomer();
      }
    });
  }

  Future<void> _checkAppVersion() async {
    final result = await _versionCheck.check();
    if (mounted) {
      setState(() {
        _versionResult = result;
        _versionCheckDone = true;
      });
    }
  }

  @override
  void dispose() {
    _dayTick?.cancel();
    _authSub?.cancel();
    _customerSub?.cancel();
    super.dispose();
  }

  String? _errorType;

  Future<void> _bindCustomer() async {
    setState(() {
      linking = true;
      linkError = null;
      _errorType = null;
    });
    try {
      final id = await api.linkAccount();
      await _customerSub?.cancel();
      _customerSub = api.watchCustomer(id).listen(
        (value) {
          if (!mounted) return;
          setState(() => account = value);
          if (value != null) {
            final now = DateTime.now();
            final due = _lastHeartbeat == null || now.difference(_lastHeartbeat!) > const Duration(minutes: 2);
            if (due) {
              _lastHeartbeat = now;
              api.heartbeat(value.id).ignore();
            }
          }
        },
        onError: (e) {
          if (!mounted) return;
          setState(() {
            _errorType = 'stream_error';
            linkError = 'Connection lost. Pull down to refresh or check your internet.';
          });
        },
      );
    } on FirebaseFunctionsException catch (e) {
      final raw = (e.message ?? e.code).trim();
      final looksInternal = e.code == 'internal' || raw.toLowerCase() == 'internal';
      final looksUnavailable = e.code == 'unavailable' || raw.toLowerCase().contains('unavailable');
      final looksBilling = raw.toLowerCase().contains('billing') || raw.contains('503');
      setState(() {
        if (e.code == 'not-found') {
          _errorType = 'no_account';
          linkError = 'No customer record for this email yet. Ask the owner to create your account on the GlobalNetwork desk.';
        } else if (looksBilling) {
          _errorType = 'backend_down';
          linkError = 'GlobalNetwork services are temporarily unavailable (backend maintenance). Please try again later.';
        } else if (looksInternal || looksUnavailable) {
          _errorType = 'backend_down';
          linkError = 'Could not connect to GlobalNetwork. Check your internet and try again.';
        } else if (e.code == 'permission-denied') {
          _errorType = 'email_mismatch';
          linkError = 'This email is not linked to a GlobalNetwork account. Sign in with the email you registered with.';
        } else {
          _errorType = 'unknown';
          linkError = e.message ?? e.code;
        }
      });
    } catch (e) {
      final raw = e.toString();
      setState(() {
        if (raw.toLowerCase().contains('internal') || raw.toLowerCase().contains('unavailable')) {
          _errorType = 'backend_down';
          linkError = 'Could not connect to GlobalNetwork. Check your internet and try again.';
        } else {
          _errorType = 'unknown';
          linkError = raw.replaceFirst('Exception: ', '');
        }
      });
    } finally {
      if (mounted) setState(() => linking = false);
    }
  }

  Widget _buildUpdateScreen({required bool required}) {
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.system_update_outlined, size: 80, color: GnTheme.cyan),
              const SizedBox(height: 24),
              Text(
                required ? 'Update Required' : 'Update Available',
                style: const TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              Text(
                _versionResult?.message ?? 'A new version of GlobalNetwork is available.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 16),
              ),
              const SizedBox(height: 8),
              Text(
                'Current version: $currentBuildNumber • Latest: ${_versionResult?.latestVersion ?? "?"}',
                style: TextStyle(color: Colors.white.withValues(alpha: 0.6), fontSize: 13),
              ),
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: () {
                  final url = _versionResult?.downloadUrl ?? '';
                  if (url.isNotEmpty) {
                    _versionCheck.openDownloadUrl(url);
                  }
                },
                icon: const Icon(Icons.download),
                label: const Text('Download Update'),
              ),
              if (!required) ...[
                const SizedBox(height: 12),
                TextButton(
                  onPressed: () => setState(() => _updateDismissed = true),
                  child: const Text('Continue without updating'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // Show mandatory update screen if update is required
    if (_versionCheckDone && _versionResult != null && _versionResult!.updateRequired) {
      return _buildUpdateScreen(required: true);
    }
    
    // Show optional update prompt (can be dismissed)
    if (_versionCheckDone && _versionResult != null && _versionResult!.updateAvailable && !_updateDismissed) {
      return _buildUpdateScreen(required: false);
    }

    if (user == null) {
      return LoginScreen(api: api, onReady: () => setState(() {}));
    }
    if (linking && account == null) {
      return const Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(),
              SizedBox(height: 16),
              Text('Opening your account…'),
            ],
          ),
        ),
      );
    }
    if (account == null) {
      IconData errorIcon;
      Color errorColor;
      String errorTitle;
      switch (_errorType) {
        case 'no_account':
          errorIcon = Icons.person_off_outlined;
          errorColor = const Color(0xFFFBBF24);
          errorTitle = 'No account found';
          break;
        case 'email_mismatch':
          errorIcon = Icons.email_outlined;
          errorColor = const Color(0xFFF87171);
          errorTitle = 'Email mismatch';
          break;
        case 'backend_down':
          errorIcon = Icons.cloud_off_outlined;
          errorColor = const Color(0xFFF87171);
          errorTitle = 'Service unavailable';
          break;
        case 'stream_error':
          errorIcon = Icons.wifi_off_outlined;
          errorColor = const Color(0xFFFBBF24);
          errorTitle = 'Connection lost';
          break;
        default:
          errorIcon = Icons.public;
          errorColor = GnTheme.cyan;
          errorTitle = 'Your GlobalNetwork account';
      }
      return Scaffold(
        appBar: AppBar(title: const Text('GlobalNetwork')),
        body: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(errorIcon, size: 64, color: errorColor),
              const SizedBox(height: 16),
              Text(
                errorTitle,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 12),
              Text(
                linkError ?? 'Could not open your account yet.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: linking ? null : _bindCustomer,
                child: Text(linking ? 'Opening…' : 'Try again'),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () async {
                  await api.signOut();
                  setState(() {
                    user = null;
                    account = null;
                  });
                },
                child: const Text('Sign out'),
              ),
            ],
          ),
        ),
      );
    }
    Future<void> signOut() async {
      await api.signOut();
      setState(() {
        user = null;
        account = null;
      });
    }

    if (account!.needsRegistration) {
      return RegistrationWizard(api: api, account: account!, onSignOut: () => signOut());
    }
    if (account!.isPendingApproval) {
      return PendingApprovalScreen(account: account!, onSignOut: () => signOut());
    }
    return HomeScreen(
      account: account!,
      onChat: () {
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(api: api, customerId: account!.id)));
      },
      onCall: () {
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => CallScreen(api: api, customerId: account!.id)));
      },
      onVideoCall: () {
        Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => CallScreen(api: api, customerId: account!.id, preferVideo: true)),
        );
      },
      onIssue: () {
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => IssueScreen(api: api, customerId: account!.id)));
      },
      onPayments: () {
        Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => PaymentHistoryScreen(api: api, customerId: account!.id)),
        );
      },
      onExtendService: () {
        Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => ExtendServiceScreen(api: api, account: account!)),
        );
      },
      onSettings: () {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => SettingsScreen(
              api: api,
              account: account!,
              onPaymentHistory: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => PaymentHistoryScreen(api: api, customerId: account!.id)),
                );
              },
              onSignOut: () => signOut(),
            ),
          ),
        );
      },
    );
  }
}
