#version=F45
# ServerHub - Fedora Server 45 - instalacion desatendida para pruebas reales.
# VM aislada de laboratorio: credenciales ficticias, sin datos reales.

lang en_US.UTF-8
keyboard us
timezone America/Managua --utc
rootpw --plaintext edgard8391

user --name=edgard --groups=wheel --gecos="Edgard Cuevas" --password=edgard8391 --plaintext

network --bootproto=dhcp --device=link --activate --hostname=serverhub-fedora
firewall --enabled --service=ssh
services --enabled=sshd,firewalld,chronyd
selinux --enforcing
firstboot --disabled
skipx

zerombr
clearpart --all --initlabel
autopart --type=plain

reboot

%packages
@core
curl
tar
openssh-server
firewalld
chrony
dnf5-plugins
%end

%post --erroronfail
systemctl enable sshd firewalld chronyd
%end
