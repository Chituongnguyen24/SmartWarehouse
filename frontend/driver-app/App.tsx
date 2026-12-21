import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, Platform, Image, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { DriverTaskProvider, useDriverTask, HomeScreen, TaskDetailScreen, ProofOfDeliveryScreen } from '@/features/delivery';
// [HƯỚNG PHÁT TRIỂN - TẠM ẨN] Giám sát nhiệt độ thùng xe
// import { ColdChainScreen } from '@/features/cold-chain';
import { EarningsScreen } from '@/features/earnings';
import { LoginScreen } from '@/features/auth';
import { COLORS } from '@/shared';
import { DeliveryTask } from '@/types/driver';
import { Navigation, PackageCheck, Receipt } from 'lucide-react-native';

type ActiveTab = 'ACTIVE' | 'PENDING' | 'EARNINGS';

const DriverMainAppContent: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { inTransitTasks, assignedTasks, tasks } = useDriverTask();
  const [currentTab, setCurrentTab] = useState<ActiveTab>(inTransitTasks.length > 0 ? 'ACTIVE' : 'PENDING');
  const [selectedTask, setSelectedTask] = useState<DeliveryTask | null>(null);
  const [inPOD, setInPOD] = useState(false);

  // Dynamic safe area bottom padding to protect tab bar from 3-button or gesture nav bar
  const bottomNavPadding = insets.bottom > 0 ? insets.bottom + 2 : (Platform.OS === 'android' ? 16 : 8);

  const liveSelectedTask = selectedTask
    ? tasks.find(t => t.id === selectedTask.id || (t.orderCode && t.orderCode === selectedTask.orderCode)) || selectedTask
    : null;

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor={COLORS.headerBg} />

      {/* Main Screen Body */}
      <View style={styles.screenContainer}>
        {inPOD && liveSelectedTask ? (
          <ProofOfDeliveryScreen
            task={liveSelectedTask}
            onBack={() => setInPOD(false)}
            onSuccess={() => {
              setInPOD(false);
              setSelectedTask(null);
              setCurrentTab('ACTIVE');
            }}
          />
        ) : liveSelectedTask ? (
          <TaskDetailScreen
            task={liveSelectedTask}
            onBack={() => setSelectedTask(null)}
            onOpenPOD={() => setInPOD(true)}
          />
        ) : (
          <>
            {(currentTab === 'ACTIVE' || currentTab === 'PENDING') && (
              <HomeScreen
                mode={currentTab}
                onSwitchMode={(m) => setCurrentTab(m)}
                onSelectTask={(task) => setSelectedTask(task)}
                onOpenPOD={(task) => {
                  setSelectedTask(task);
                  setInPOD(true);
                }}
              />
            )}
            {currentTab === 'EARNINGS' && <EarningsScreen />}
          </>
        )}
      </View>

      {/* Bottom Nav Bar (Only when not in detail/POD view) */}
      {!selectedTask && !inPOD && (
        <View style={[styles.bottomNavContainer, { paddingBottom: bottomNavPadding }]}>
          <View style={styles.tabBar}>
            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => setCurrentTab('ACTIVE')}
              activeOpacity={0.8}
            >
              <View style={[styles.iconWrapper, currentTab === 'ACTIVE' && styles.iconWrapperActive]}>
                <Navigation
                  size={20}
                  color={currentTab === 'ACTIVE' ? '#38bdf8' : '#94a3b8'}
                />
                {inTransitTasks.length > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{inTransitTasks.length}</Text>
                  </View>
                )}
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  currentTab === 'ACTIVE' && styles.tabLabelActive,
                ]}
              >
                Đang giao
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => setCurrentTab('PENDING')}
              activeOpacity={0.8}
            >
              <View style={[styles.iconWrapper, currentTab === 'PENDING' && styles.iconWrapperActive]}>
                <PackageCheck
                  size={20}
                  color={currentTab === 'PENDING' ? '#38bdf8' : '#94a3b8'}
                />
                {assignedTasks.length > 0 && (
                  <View style={[styles.badge, { backgroundColor: '#f59e0b' }]}>
                    <Text style={styles.badgeText}>{assignedTasks.length}</Text>
                  </View>
                )}
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  currentTab === 'PENDING' && styles.tabLabelActive,
                ]}
              >
                Chờ nhận
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.tabItem}
              onPress={() => setCurrentTab('EARNINGS')}
              activeOpacity={0.8}
            >
              <View style={[styles.iconWrapper, currentTab === 'EARNINGS' && styles.iconWrapperActive]}>
                <Receipt
                  size={20}
                  color={currentTab === 'EARNINGS' ? '#38bdf8' : '#94a3b8'}
                />
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  currentTab === 'EARNINGS' && styles.tabLabelActive,
                ]}
              >
                Đối soát & COD
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const DriverAppRoot: React.FC = () => {
  const { isAuthenticated, isSessionChecking } = useDriverTask();

  if (isSessionChecking) {
    return (
      <View style={{ flex: 1, backgroundColor: '#f8fafc', alignItems: 'center', justifyContent: 'center' }}>
        <Image
          source={require('./assets/logos/logo_full.png')}
          style={{ width: 220, height: 60, marginBottom: 16 }}
          resizeMode="contain"
        />
        <ActivityIndicator size="small" color="#059669" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return <DriverMainAppContent />;
};

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <DriverTaskProvider>
        <DriverAppRoot />
      </DriverTaskProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  screenContainer: {
    flex: 1,
  },
  bottomNavContainer: {
    backgroundColor: COLORS.headerBg,
    borderTopWidth: 1,
    borderColor: '#1e293b',
    flexShrink: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 8,
  },
  tabBar: {
    flexDirection: 'row',
    height: 52,
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'transparent',
    paddingTop: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  iconWrapper: {
    paddingHorizontal: 16,
    paddingVertical: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  iconWrapperActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#94a3b8',
    letterSpacing: 0.2,
  },
  tabLabelActive: {
    color: '#38bdf8',
    fontWeight: '700',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
    backgroundColor: '#ef4444',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
});
